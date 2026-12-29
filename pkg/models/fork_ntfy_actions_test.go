// Vikunja is a to-do list application to facilitate your life.
// Copyright 2018-present Vikunja and contributors. All rights reserved.
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU Affero General Public License for more details.
//
// You should have received a copy of the GNU Affero General Public License
// along with this program.  If not, see <https://www.gnu.org/licenses/>.

package models

import (
	"encoding/json"
	"testing"
	"time"

	"code.vikunja.io/api/pkg/config"
	"code.vikunja.io/api/pkg/db"
	"code.vikunja.io/api/pkg/events"
	"code.vikunja.io/api/pkg/user"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func setupNtfyActions(t *testing.T) *user.User {
	t.Helper()
	db.LoadAndAssertFixtures(t)
	previous := config.ServicePublicURL.GetString()
	config.ServicePublicURL.Set("https://lamboard.example.com/")
	t.Cleanup(func() { config.ServicePublicURL.Set(previous) })
	saveNtfyForActions(t, &NtfySettings{Enabled: true, Topic: "topic", ActionsEnabled: true})

	s := db.NewSession()
	defer s.Close()
	u, err := user.GetUserByID(s, 1)
	require.NoError(t, err)
	return u
}

func saveNtfyForActions(t *testing.T, settings *NtfySettings) {
	t.Helper()
	s := db.NewSession()
	defer s.Close()
	_, err := SaveNtfySettings(s, 1, settings)
	require.NoError(t, err)
	require.NoError(t, s.Commit())
}

func ntfyActionToken(t *testing.T, action *NtfyAction) string {
	t.Helper()
	body := struct{ Token string }{}
	require.NoError(t, json.Unmarshal([]byte(action.Body), &body))
	require.Len(t, body.Token, ntfyActionTokenLength)
	return body.Token
}

func loadTaskWithReminders(t *testing.T, id int64) (*Task, []*TaskReminder) {
	t.Helper()
	s := db.NewSession()
	defer s.Close()
	task, err := GetTaskByIDSimple(s, id)
	require.NoError(t, err)
	reminders, err := getRemindersForTasks(s, []int64{id})
	require.NoError(t, err)
	return &task, reminders
}

func execSQL(t *testing.T, query string, args ...interface{}) {
	t.Helper()
	s := db.NewSession()
	defer s.Close()
	_, err := s.Exec(append([]interface{}{query}, args...)...)
	require.NoError(t, err)
	require.NoError(t, s.Commit())
}

func TestCreateNtfyActions(t *testing.T) {
	t.Run("overdue task gets both buttons", func(t *testing.T) {
		u := setupNtfyActions(t)
		actions, err := createNtfyActions(u, "task.overdue", 5)
		require.NoError(t, err)
		require.Len(t, actions, 2)
		assert.Equal(t, "Done", actions[0].Label)
		assert.Equal(t, "Postpone to tomorrow", actions[1].Label)
		for _, a := range actions {
			token := ntfyActionToken(t, a)
			assert.Equal(t, "http", a.Action)
			assert.True(t, a.Clear)
			assert.Equal(t, "https://lamboard.example.com/api/v2/ntfy-actions", a.URL)
			db.AssertExists(t, "fork_ntfy_action_tokens", map[string]interface{}{"token_hash": hashNtfyActionToken(token), "task_id": 5, "user_id": 1}, false)
			db.AssertMissing(t, "fork_ntfy_action_tokens", map[string]interface{}{"token_hash": token})
		}
	})
	t.Run("a task without a date can only be completed", func(t *testing.T) {
		u := setupNtfyActions(t)
		actions, err := createNtfyActions(u, "task.created", 1)
		require.NoError(t, err)
		require.Len(t, actions, 1)
		assert.Equal(t, "Done", actions[0].Label)
	})
	t.Run("no buttons", func(t *testing.T) {
		u := setupNtfyActions(t)
		for name, tc := range map[string]struct {
			event string
			task  int64
		}{
			"done task":           {"task.updated", 2},
			"event about removal": {"task.deleted", 5},
			"read only task":      {"task.updated", 15},
		} {
			actions, err := createNtfyActions(u, tc.event, tc.task)
			require.NoError(t, err, name)
			assert.Empty(t, actions, name)
		}
	})
}

func TestNotificationRouterNtfyActions(t *testing.T) {
	rules := &ProjectNotificationSettings{Rules: []*ProjectNotificationRule{{Event: "task.updated", Channel: NotificationChannelNtfy}}}
	event := &TaskUpdatedEvent{Task: &Task{ID: 5, Title: "task #5", ProjectID: 1}, Doer: &user.User{ID: 2}}

	setupNtfyActions(t)
	ts, rec := newNtfyServer(t)
	setupRoutingRules(t, 1, rules, ts.URL)
	events.TestListener(t, event, &NotificationRouter{EventName: "task.updated"})
	require.Len(t, rec.messages, 1)
	assert.Empty(t, rec.messages[0].Actions, "the buttons are opt-in")

	saveNtfyForActions(t, &NtfySettings{Enabled: true, ServerURL: ts.URL, Topic: "topic", ActionsEnabled: true})
	events.TestListener(t, event, &NotificationRouter{EventName: "task.updated"})
	require.Len(t, rec.messages, 2)
	require.Len(t, rec.messages[1].Actions, 2)
	require.NoError(t, RunNtfyAction(t.Context(), ntfyActionToken(t, rec.messages[1].Actions[0])))
	task, _ := loadTaskWithReminders(t, 5)
	assert.True(t, task.Done)
}

func TestRunNtfyAction(t *testing.T) {
	create := func(t *testing.T, u *user.User, event string, taskID int64) (done, tomorrow string) {
		t.Helper()
		actions, err := createNtfyActions(u, event, taskID)
		require.NoError(t, err)
		require.Len(t, actions, 2)
		return ntfyActionToken(t, actions[0]), ntfyActionToken(t, actions[1])
	}

	t.Run("done works once and only on its task", func(t *testing.T) {
		u := setupNtfyActions(t)
		done, _ := create(t, u, "task.overdue", 5)
		events.ClearDispatchedEvents()
		require.NoError(t, RunNtfyAction(t.Context(), done))
		task, _ := loadTaskWithReminders(t, 5)
		assert.True(t, task.Done)
		other, _ := loadTaskWithReminders(t, 6)
		assert.False(t, other.Done)
		updated := events.GetDispatchedEvents((&TaskUpdatedEvent{}).Name())
		require.Len(t, updated, 1)
		assert.Equal(t, int64(1), updated[0].(*TaskUpdatedEvent).Doer.ID)

		// Reopened by hand: the used button must not complete it again.
		execSQL(t, "UPDATE tasks SET done = ?, done_at = NULL WHERE id = 5", false)
		require.NoError(t, RunNtfyAction(t.Context(), done))
		task, _ = loadTaskWithReminders(t, 5)
		assert.False(t, task.Done)
	})
	t.Run("a repeating task completed meanwhile keeps its next occurrence", func(t *testing.T) {
		u := setupNtfyActions(t)
		done, tomorrow := create(t, u, "task.overdue", 28)
		execSQL(t, "UPDATE fork_ntfy_action_tokens SET created = ?", time.Now().Add(-time.Hour).UTC().Format(time.DateTime))
		second, _ := create(t, u, "task.overdue", 28)
		require.NoError(t, RunNtfyAction(t.Context(), second))
		next, _ := loadTaskWithReminders(t, 28)
		assert.False(t, next.Done)
		assert.True(t, next.DueDate.After(time.Now()))

		require.NoError(t, RunNtfyAction(t.Context(), done))
		require.NoError(t, RunNtfyAction(t.Context(), tomorrow))
		after, _ := loadTaskWithReminders(t, 28)
		assert.True(t, next.DueDate.Equal(after.DueDate))
	})
	t.Run("refused tokens", func(t *testing.T) {
		for name, breakIt := range map[string]func(t *testing.T){
			"expired": func(t *testing.T) {
				execSQL(t, "UPDATE fork_ntfy_action_tokens SET expires_at = '2020-01-01 00:00:00'")
			},
			"access lost":   func(t *testing.T) { execSQL(t, "UPDATE tasks SET project_id = 20 WHERE id = 5") },
			"task deleted":  func(t *testing.T) { execSQL(t, "DELETE FROM tasks WHERE id = 5") },
			"user disabled": func(t *testing.T) { execSQL(t, "UPDATE users SET status = 2 WHERE id = 1") },
			"buttons off":   func(t *testing.T) { saveNtfyForActions(t, &NtfySettings{Enabled: true, Topic: "topic"}) },
			"topic changed": func(t *testing.T) {
				saveNtfyForActions(t, &NtfySettings{Enabled: true, Topic: "new", ActionsEnabled: true})
			},
			"ntfy turned off": func(t *testing.T) { saveNtfyForActions(t, &NtfySettings{Topic: "topic", ActionsEnabled: true}) },
		} {
			t.Run(name, func(t *testing.T) {
				u := setupNtfyActions(t)
				done, tomorrow := create(t, u, "task.overdue", 5)
				breakIt(t)
				require.ErrorIs(t, RunNtfyAction(t.Context(), done), ErrNtfyActionInvalid)
				require.ErrorIs(t, RunNtfyAction(t.Context(), tomorrow), ErrNtfyActionInvalid)
				db.AssertMissing(t, "tasks", map[string]interface{}{"id": 5, "done": true})
			})
		}
		setupNtfyActions(t)
		require.ErrorIs(t, RunNtfyAction(t.Context(), "made-up"), ErrNtfyActionInvalid)
	})
	t.Run("saving other settings keeps the buttons", func(t *testing.T) {
		u := setupNtfyActions(t)
		done, _ := create(t, u, "task.overdue", 5)
		saveNtfyForActions(t, &NtfySettings{Enabled: true, Topic: "topic", ActionsEnabled: true, DefaultPriority: 5})
		require.NoError(t, RunNtfyAction(t.Context(), done))
	})
}

func TestPostponeTaskToTomorrow(t *testing.T) {
	paris, err := time.LoadLocation("Europe/Paris")
	require.NoError(t, err)
	// 00:30 in Paris on the 24th, still the 23rd in UTC. Summer time starts on March 29th.
	now := time.Date(2026, 3, 24, 0, 30, 0, 0, paris)
	at := func(day, hour int) time.Time { return time.Date(2026, 3, day, hour, 0, 0, 0, paris) }

	run := func(t *testing.T, now time.Time, task *Task, reminders ...*TaskReminder) (*Task, []*TaskReminder) {
		t.Helper()
		u := setupNtfyActions(t)
		u.Timezone = "Europe/Paris"
		s := db.NewSession()
		defer s.Close()
		task.ID = 1
		_, err := s.ID(1).Cols("due_date", "start_date", "end_date").Update(task)
		require.NoError(t, err)
		for _, r := range reminders {
			r.TaskID = 1
			_, err = s.Insert(r)
			require.NoError(t, err)
		}
		stored, err := GetTaskByIDSimple(s, 1)
		require.NoError(t, err)
		require.NoError(t, postponeTaskToTomorrow(s, u, &stored, now))
		require.NoError(t, s.Commit())
		return loadTaskWithReminders(t, 1)
	}
	equal := func(t *testing.T, want, got time.Time) {
		t.Helper()
		assert.True(t, want.Equal(got), "want %s, got %s", want, got.In(paris))
	}

	t.Run("overdue task moves with its dates and reminders", func(t *testing.T) {
		task, reminders := run(t, now, &Task{StartDate: at(20, 9), DueDate: at(21, 18), EndDate: at(21, 19)},
			&TaskReminder{Reminder: at(21, 8)},
			&TaskReminder{Reminder: at(23, 10)},
			&TaskReminder{Reminder: at(21, 17), RelativeTo: ReminderRelationDueDate, RelativePeriod: -3600})
		equal(t, at(25, 18), task.DueDate)
		equal(t, at(24, 9), task.StartDate)
		equal(t, at(25, 19), task.EndDate)
		require.Len(t, reminders, 3)
		equal(t, at(25, 8), reminders[0].Reminder)
		equal(t, at(25, 10), reminders[1].Reminder)
		equal(t, at(25, 17), reminders[2].Reminder)
		assert.Equal(t, "task #1", task.Title)
	})
	t.Run("keeps the time of day across summer time", func(t *testing.T) {
		task, _ := run(t, at(28, 12), &Task{DueDate: at(28, 18)})
		equal(t, at(29, 18), task.DueDate)
	})
	t.Run("due later: only the reminder comes back tomorrow", func(t *testing.T) {
		task, reminders := run(t, at(24, 12), &Task{DueDate: at(27, 18)},
			&TaskReminder{Reminder: at(24, 11)}, &TaskReminder{Reminder: at(26, 11)})
		equal(t, at(27, 18), task.DueDate)
		require.Len(t, reminders, 2)
		equal(t, at(25, 11), reminders[0].Reminder)
		equal(t, at(26, 11), reminders[1].Reminder)
	})
	t.Run("due later with a relative reminder: adds one", func(t *testing.T) {
		_, reminders := run(t, at(24, 19), &Task{DueDate: at(27, 18)},
			&TaskReminder{Reminder: at(24, 18), RelativeTo: ReminderRelationDueDate, RelativePeriod: -3 * 86400})
		require.Len(t, reminders, 2)
		equal(t, at(24, 18), reminders[0].Reminder)
		equal(t, at(25, 18), reminders[1].Reminder)
	})
	t.Run("already planned for later", func(t *testing.T) {
		task, reminders := run(t, at(24, 12), &Task{DueDate: at(25, 18)})
		equal(t, at(25, 18), task.DueDate)
		assert.Empty(t, reminders)
	})
}
