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
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"time"

	"code.vikunja.io/api/pkg/config"
	"code.vikunja.io/api/pkg/db"
	"code.vikunja.io/api/pkg/events"
	"code.vikunja.io/api/pkg/i18n"
	"code.vikunja.io/api/pkg/user"
	"code.vikunja.io/api/pkg/utils"

	"xorm.io/xorm"
)

// Fork feature: act on a task from the buttons of an ntfy notification.
//
// Each button carries its own random token. Whoever holds it can run exactly
// one action on one task, once, on behalf of the notified user, until it
// expires. No login is involved, so the user has to opt in (ActionsEnabled).

const (
	NtfyActionDone     = "done"
	NtfyActionTomorrow = "tomorrow"

	ntfyActionLifetime    = 24 * time.Hour
	ntfyActionTokenLength = 43 // 256 bits of alphanumerical characters
	ntfyActionPath        = "api/v2/ntfy-actions"
)

// ntfyActionEvents are the events after which acting on the task makes sense.
var ntfyActionEvents = map[string]bool{
	"task.created":          true,
	"task.updated":          true,
	"task.restored":         true,
	"task.assignee.created": true,
	"task.comment.created":  true,
	"task.reminder.fired":   true,
	"task.overdue":          true,
}

// ErrNtfyActionInvalid is returned for every token that can't be used, without saying why.
var ErrNtfyActionInvalid = errors.New("this ntfy action is invalid or has expired")

// NtfyActionToken allows one action on one task without a login.
type NtfyActionToken struct {
	ID        int64     `xorm:"bigint autoincr not null unique pk"`
	TokenHash string    `xorm:"varchar(64) not null unique"`
	UserID    int64     `xorm:"bigint not null index"`
	TaskID    int64     `xorm:"bigint not null"`
	Action    string    `xorm:"varchar(20) not null"`
	Used      bool      `xorm:"not null default false"`
	ExpiresAt time.Time `xorm:"datetime not null index"`
	Created   time.Time `xorm:"created not null"`
}

// TableName holds the table name
func (*NtfyActionToken) TableName() string {
	return "fork_ntfy_action_tokens"
}

// NtfyAction is a button of an ntfy notification (https://docs.ntfy.sh/publish/#send-http-request).
type NtfyAction struct {
	Action  string            `json:"action"`
	Label   string            `json:"label"`
	URL     string            `json:"url"`
	Method  string            `json:"method,omitempty"`
	Headers map[string]string `json:"headers,omitempty"`
	Body    string            `json:"body,omitempty"`
	Clear   bool              `json:"clear,omitempty"`
}

func hashNtfyActionToken(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

func deleteNtfyActionTokensOfUser(s *xorm.Session, userID int64) error {
	_, err := s.Where("user_id = ?", userID).Delete(&NtfyActionToken{})
	return err
}

// createNtfyActions returns the buttons for a notification about the task, with freshly stored tokens.
func createNtfyActions(u *user.User, eventName string, taskID int64) ([]*NtfyAction, error) {
	if !ntfyActionEvents[eventName] || taskID == 0 || config.ServicePublicURL.GetString() == "" {
		return nil, nil
	}

	s, err := db.NewWriteSession()
	if err != nil {
		return nil, err
	}
	defer s.Close()

	can, err := (&Task{ID: taskID}).CanUpdate(s, u)
	if err != nil || !can {
		return nil, err
	}
	task, err := GetTaskByIDSimple(s, taskID)
	if err != nil || task.Done {
		return nil, err
	}

	now := time.Now()
	loc := userLocation(u)
	type button struct{ action, label string }
	buttons := []button{{NtfyActionDone, i18n.T(u.Lang(), "fork.notify.action_done")}}
	if eventName == "task.reminder.fired" || (!task.DueDate.IsZero() && daysUntilTomorrow(task.DueDate, now, loc) > 0) {
		buttons = append(buttons, button{NtfyActionTomorrow, i18n.T(u.Lang(), "fork.notify.action_tomorrow")})
	}

	if _, err := s.Where("expires_at < ?", now).Delete(&NtfyActionToken{}); err != nil {
		return nil, err
	}
	actions := make([]*NtfyAction, 0, len(buttons))
	for _, b := range buttons {
		token, err := utils.CryptoRandomString(ntfyActionTokenLength)
		if err != nil {
			return nil, err
		}
		_, err = s.Insert(&NtfyActionToken{
			TokenHash: hashNtfyActionToken(token),
			UserID:    u.ID,
			TaskID:    taskID,
			Action:    b.action,
			ExpiresAt: now.Add(ntfyActionLifetime),
		})
		if err != nil {
			return nil, err
		}
		actions = append(actions, &NtfyAction{
			Action:  "http",
			Label:   b.label,
			URL:     config.ServicePublicURL.GetString() + ntfyActionPath,
			Method:  "POST",
			Headers: map[string]string{"Content-Type": "application/json"},
			// In the body rather than the URL, so it stays out of access logs.
			Body:  `{"token":"` + token + `"}`,
			Clear: true,
		})
	}
	return actions, s.Commit()
}

// RunNtfyAction runs the action a token stands for, as the user it was sent to.
// Using a token again changes nothing and is no error: ntfy may repeat a request whose answer got lost.
func RunNtfyAction(ctx context.Context, token string) error {
	hash := hashNtfyActionToken(token)

	// Reject unknown tokens before taking the write lock, anyone can call this.
	rs := db.NewSession()
	known, err := rs.Where("token_hash = ?", hash).Exist(&NtfyActionToken{})
	rs.Close()
	if err != nil {
		return err
	}
	if !known {
		return ErrNtfyActionInvalid
	}

	s, err := db.NewWriteSession()
	if err != nil {
		return err
	}
	defer s.Close()
	defer events.CleanupPending(s)

	if err := runNtfyAction(s, hash, time.Now()); err != nil {
		_ = s.Rollback()
		return err
	}
	if err := s.Commit(); err != nil {
		return err
	}
	events.DispatchPending(ctx, s)
	return nil
}

func runNtfyAction(s *xorm.Session, hash string, now time.Time) error {
	stored := &NtfyActionToken{}
	has, err := s.Where("token_hash = ? AND expires_at > ?", hash, now).Get(stored)
	if err != nil {
		return err
	}
	if !has {
		return ErrNtfyActionInvalid
	}

	u, err := user.GetUserByID(s, stored.UserID)
	if user.IsErrUserDoesNotExist(err) || user.IsErrAccountDisabled(err) || user.IsErrAccountLocked(err) {
		return ErrNtfyActionInvalid
	}
	if err != nil {
		return err
	}
	settings, err := GetNtfySettings(s, u.ID)
	if err != nil {
		return err
	}
	if !webhookOwnerActive(u) || !settings.Enabled || !settings.ActionsEnabled {
		return ErrNtfyActionInvalid
	}

	can, err := (&Task{ID: stored.TaskID}).CanUpdate(s, u)
	if IsErrTaskDoesNotExist(err) || IsErrProjectDoesNotExist(err) || IsErrProjectIsArchived(err) {
		return ErrNtfyActionInvalid
	}
	if err != nil {
		return err
	}
	if !can {
		return ErrNtfyActionInvalid
	}

	// The condition makes two simultaneous requests act only once.
	claimed, err := s.Where("id = ? AND used = ?", stored.ID, false).Cols("used").Update(&NtfyActionToken{Used: true})
	if err != nil || claimed == 0 {
		return err
	}

	task, err := GetTaskByIDSimple(s, stored.TaskID)
	if err != nil {
		return err
	}
	// Completed since the notification was sent. A repeating task is open again
	// by now: acting on it would hit its next occurrence.
	if task.Done || task.DoneAt.After(stored.Created) {
		return nil
	}

	switch stored.Action {
	case NtfyActionDone:
		return (&Task{ID: task.ID, Done: true}).updateSingleTask(s, u, []string{"done"})
	case NtfyActionTomorrow:
		return postponeTaskToTomorrow(s, u, &task, now)
	default:
		return ErrNtfyActionInvalid
	}
}

func userLocation(u *user.User) *time.Location {
	if u.Timezone != "" {
		if loc, err := time.LoadLocation(u.Timezone); err == nil {
			return loc
		}
	}
	return config.GetTimeZone()
}

// daysUntilTomorrow returns how many calendar days separate t from the day after now, in loc.
func daysUntilTomorrow(t, now time.Time, loc *time.Location) int {
	day := func(t time.Time) time.Time {
		y, m, d := t.In(loc).Date()
		return time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
	}
	return int(day(now).AddDate(0, 0, 1).Sub(day(t)).Hours() / 24)
}

// postponeTaskToTomorrow moves a task due today or earlier to tomorrow and keeps the time of day.
// Start and end date move along. A task without such a due date is reminded again tomorrow instead.
func postponeTaskToTomorrow(s *xorm.Session, u *user.User, task *Task, now time.Time) error {
	loc := userLocation(u)
	addDays := func(t time.Time, days int) time.Time { return t.In(loc).AddDate(0, 0, days) }

	reminders, err := getRemindersForTasks(s, []int64{task.ID})
	if err != nil {
		return err
	}
	update := &Task{ID: task.ID, Reminders: reminders}

	if days := daysUntilTomorrow(task.DueDate, now, loc); !task.DueDate.IsZero() && days > 0 {
		update.DueDate = addDays(task.DueDate, days)
		fields := []string{"due_date", "reminders"}
		if !task.StartDate.IsZero() {
			update.StartDate = addDays(task.StartDate, days)
			fields = append(fields, "start_date")
		}
		if !task.EndDate.IsZero() {
			update.EndDate = addDays(task.EndDate, days)
			fields = append(fields, "end_date")
		}
		for _, r := range update.Reminders {
			// Relative reminders follow their date by themselves.
			toTomorrow := daysUntilTomorrow(r.Reminder, now, loc)
			if r.RelativeTo == "" && toTomorrow > 0 {
				r.Reminder = addDays(r.Reminder, min(days, toTomorrow))
			}
		}
		return update.updateSingleTask(s, u, fields)
	}

	var last *TaskReminder
	for _, r := range update.Reminders {
		if !r.Reminder.After(now) && (last == nil || r.Reminder.After(last.Reminder)) {
			last = r
		}
	}
	if last == nil {
		return nil // planned for later in the meantime
	}
	tomorrow := addDays(last.Reminder, daysUntilTomorrow(last.Reminder, now, loc))
	if last.RelativeTo == "" {
		last.Reminder = tomorrow
	} else {
		update.Reminders = append(update.Reminders, &TaskReminder{Reminder: tomorrow})
	}
	return update.updateSingleTask(s, u, []string{"reminders"})
}
