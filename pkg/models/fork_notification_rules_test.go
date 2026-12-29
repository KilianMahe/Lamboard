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
	"io"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"

	"code.vikunja.io/api/pkg/db"
	"code.vikunja.io/api/pkg/events"
	"code.vikunja.io/api/pkg/notifications"
	"code.vikunja.io/api/pkg/user"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type ntfyRecorder struct {
	mu       sync.Mutex
	messages []NtfyMessage
	auth     []string
}

func newNtfyServer(t *testing.T) (*httptest.Server, *ntfyRecorder) {
	rec := &ntfyRecorder{}
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		m := NtfyMessage{}
		_ = json.Unmarshal(body, &m)
		rec.mu.Lock()
		rec.messages = append(rec.messages, m)
		rec.auth = append(rec.auth, r.Header.Get("Authorization"))
		rec.mu.Unlock()
		w.WriteHeader(http.StatusOK)
	}))
	t.Cleanup(ts.Close)
	previous := webhookClient
	webhookClient = ts.Client()
	t.Cleanup(func() { webhookClient = previous })
	return ts, rec
}

func TestNtfySettings(t *testing.T) {
	t.Run("defaults when nothing is stored", func(t *testing.T) {
		db.LoadAndAssertFixtures(t)
		s := db.NewSession()
		defer s.Close()
		settings, err := GetNtfySettings(s, 1)
		require.NoError(t, err)
		assert.Equal(t, ntfyDefaultServer, settings.ServerURL)
		assert.Equal(t, ntfyDefaultPriority, settings.DefaultPriority)
		assert.False(t, settings.Enabled)
	})
	t.Run("save keeps the token unless cleared", func(t *testing.T) {
		db.LoadAndAssertFixtures(t)
		s := db.NewSession()
		defer s.Close()
		_, err := SaveNtfySettings(s, 1, &NtfySettings{Enabled: true, ServerURL: "https://ntfy.example.com/", Topic: "my-topic", Token: "tk_secret"})
		require.NoError(t, err)
		saved, err := SaveNtfySettings(s, 1, &NtfySettings{Enabled: true, ServerURL: "https://ntfy.example.com", Topic: "other", DefaultPriority: 5})
		require.NoError(t, err)
		assert.Equal(t, "tk_secret", saved.Token)
		assert.Equal(t, "https://ntfy.example.com", saved.ServerURL)
		saved.Mask()
		assert.True(t, saved.HasToken)
		assert.Empty(t, saved.Token)

		cleared, err := SaveNtfySettings(s, 1, &NtfySettings{Enabled: true, Topic: "other", ClearToken: true})
		require.NoError(t, err)
		assert.Empty(t, cleared.Token)
		assert.Equal(t, ntfyDefaultServer, cleared.ServerURL)
	})
	t.Run("basic auth credentials", func(t *testing.T) {
		db.LoadAndAssertFixtures(t)
		s := db.NewSession()
		defer s.Close()
		_, err := SaveNtfySettings(s, 1, &NtfySettings{Topic: "t", Username: " kilian ", Password: "pw"})
		require.NoError(t, err)
		saved, err := SaveNtfySettings(s, 1, &NtfySettings{Topic: "t", Username: "kilian"})
		require.NoError(t, err)
		assert.Equal(t, "kilian", saved.Username)
		assert.Equal(t, "pw", saved.Password, "an empty password keeps the stored one")
		saved.Mask()
		assert.True(t, saved.HasPassword)
		assert.Empty(t, saved.Password)

		noUser, err := SaveNtfySettings(s, 1, &NtfySettings{Topic: "t", Password: "ignored"})
		require.NoError(t, err)
		assert.Empty(t, noUser.Username)
		assert.Empty(t, noUser.Password, "removing the user name removes the password")

		_, err = SaveNtfySettings(s, 1, &NtfySettings{Topic: "t", Username: "a:b"})
		require.Error(t, err)
	})
	t.Run("validation", func(t *testing.T) {
		db.LoadAndAssertFixtures(t)
		s := db.NewSession()
		defer s.Close()
		for _, in := range []*NtfySettings{
			{Enabled: true},
			{Topic: "has spaces"},
			{Topic: "ok", ServerURL: "ftp://x"},
			{Topic: "ok", DefaultPriority: 9},
		} {
			_, err := SaveNtfySettings(s, 1, in)
			require.Error(t, err)
			var validationErr ValidationHTTPError
			assert.ErrorAs(t, err, &validationErr)
		}
	})
}

func TestReplaceProjectNotificationSettings(t *testing.T) {
	u := &user.User{ID: 1}

	t.Run("stores, dedupes and reads back", func(t *testing.T) {
		db.LoadAndAssertFixtures(t)
		s := db.NewSession()
		defer s.Close()
		hook := &Webhook{UserID: 1, OwnerID: 1, CreatedByID: 1, TargetURL: "https://example.com", Events: []string{}, IsEnabled: true}
		_, err := s.Insert(hook)
		require.NoError(t, err)

		_, err = ReplaceProjectNotificationSettings(s, u, 1, &ProjectNotificationSettings{
			NtfyTopic:       "project-one",
			IncludeChildren: true,
			Rules: []*ProjectNotificationRule{
				{Event: "task.created", Channel: NotificationChannelNtfy},
				{Event: "task.created", Channel: NotificationChannelNtfy},
				{Event: "task.created", Channel: NotificationChannelEmail, WebhookID: 99},
				{Event: "task.comment.created", Channel: NotificationChannelWebhook, WebhookID: hook.ID},
			},
		})
		require.NoError(t, err)

		got, err := GetProjectNotificationSettings(s, u, 1)
		require.NoError(t, err)
		assert.Equal(t, "project-one", got.NtfyTopic)
		assert.True(t, got.IncludeChildren)
		require.Len(t, got.Rules, 3)
		for _, r := range got.Rules {
			if r.Channel == NotificationChannelEmail {
				assert.Zero(t, r.WebhookID)
			}
		}

		// Replacing removes the old rules.
		_, err = ReplaceProjectNotificationSettings(s, u, 1, &ProjectNotificationSettings{})
		require.NoError(t, err)
		got, err = GetProjectNotificationSettings(s, u, 1)
		require.NoError(t, err)
		assert.Empty(t, got.Rules)
		assert.False(t, got.IncludeChildren)
	})
	t.Run("rejects unknown events, channels and foreign webhooks", func(t *testing.T) {
		db.LoadAndAssertFixtures(t)
		s := db.NewSession()
		defer s.Close()
		foreign := &Webhook{UserID: 2, OwnerID: 2, CreatedByID: 2, TargetURL: "https://example.com", Events: []string{}, IsEnabled: true}
		_, err := s.Insert(foreign)
		require.NoError(t, err)

		for _, rule := range []*ProjectNotificationRule{
			{Event: "team.created", Channel: NotificationChannelNtfy},
			{Event: "task.created", Channel: "sms"},
			{Event: "task.created", Channel: NotificationChannelWebhook, WebhookID: foreign.ID},
		} {
			_, err := ReplaceProjectNotificationSettings(s, u, 1, &ProjectNotificationSettings{Rules: []*ProjectNotificationRule{rule}})
			require.Error(t, err)
			var validationErr ValidationHTTPError
			assert.ErrorAs(t, err, &validationErr)
		}
	})
	t.Run("needs read access", func(t *testing.T) {
		db.LoadAndAssertFixtures(t)
		s := db.NewSession()
		defer s.Close()
		_, err := GetProjectNotificationSettings(s, u, 2)
		require.Error(t, err)
		_, err = ReplaceProjectNotificationSettings(s, u, 2, &ProjectNotificationSettings{})
		require.Error(t, err)
	})
	t.Run("deleting a webhook removes its rules", func(t *testing.T) {
		db.LoadAndAssertFixtures(t)
		s := db.NewSession()
		defer s.Close()
		hook := &Webhook{UserID: 1, OwnerID: 1, CreatedByID: 1, TargetURL: "https://example.com", Events: []string{}, IsEnabled: true}
		_, err := s.Insert(hook)
		require.NoError(t, err)
		_, err = ReplaceProjectNotificationSettings(s, u, 1, &ProjectNotificationSettings{Rules: []*ProjectNotificationRule{
			{Event: "task.created", Channel: NotificationChannelWebhook, WebhookID: hook.ID},
			{Event: "task.created", Channel: NotificationChannelEmail},
		}})
		require.NoError(t, err)
		require.NoError(t, hook.Delete(s, u))
		got, err := GetProjectNotificationSettings(s, u, 1)
		require.NoError(t, err)
		require.Len(t, got.Rules, 1)
		assert.Equal(t, NotificationChannelEmail, got.Rules[0].Channel)
	})
}

func setupRoutingRules(t *testing.T, projectID int64, settings *ProjectNotificationSettings, ntfyURL string) {
	s := db.NewSession()
	defer s.Close()
	_, err := SaveNtfySettings(s, 1, &NtfySettings{Enabled: true, ServerURL: ntfyURL, Topic: "user-topic", Token: "tk_abc"})
	require.NoError(t, err)
	_, err = ReplaceProjectNotificationSettings(s, &user.User{ID: 1}, projectID, settings)
	require.NoError(t, err)
	require.NoError(t, s.Commit())
}

func TestNotificationRouter(t *testing.T) {
	doer := &user.User{ID: 2, Username: "user2"}

	t.Run("pushes to ntfy and mails for a matching rule", func(t *testing.T) {
		db.LoadAndAssertFixtures(t)
		notifications.Fake()
		t.Cleanup(notifications.Unfake)
		ts, rec := newNtfyServer(t)
		setupRoutingRules(t, 1, &ProjectNotificationSettings{NtfyTopic: "project-topic", Rules: []*ProjectNotificationRule{
			{Event: "task.updated", Channel: NotificationChannelNtfy},
			{Event: "task.updated", Channel: NotificationChannelEmail},
		}}, ts.URL)

		events.TestListener(t, &TaskUpdatedEvent{Task: &Task{ID: 1, Title: "task #1", ProjectID: 1}, Doer: doer}, &NotificationRouter{EventName: "task.updated"})

		require.Len(t, rec.messages, 1)
		assert.Equal(t, "project-topic", rec.messages[0].Topic)
		assert.Contains(t, rec.messages[0].Title, "task #1")
		assert.Contains(t, rec.messages[0].Message, "user2")
		assert.Contains(t, rec.messages[0].Click, "tasks/1")
		assert.Equal(t, "Bearer tk_abc", rec.auth[0])
		notifications.AssertSent(t, &RoutedNotification{EventName: "task.updated"})
	})
	t.Run("ignores other events and the doer's own actions", func(t *testing.T) {
		db.LoadAndAssertFixtures(t)
		ts, rec := newNtfyServer(t)
		setupRoutingRules(t, 1, &ProjectNotificationSettings{Rules: []*ProjectNotificationRule{
			{Event: "task.updated", Channel: NotificationChannelNtfy},
		}}, ts.URL)

		events.TestListener(t, &TaskCreatedEvent{Task: &Task{ID: 1, ProjectID: 1}, Doer: doer}, &NotificationRouter{EventName: "task.created"})
		events.TestListener(t, &TaskUpdatedEvent{Task: &Task{ID: 1, ProjectID: 1}, Doer: &user.User{ID: 1}}, &NotificationRouter{EventName: "task.updated"})
		assert.Empty(t, rec.messages)
	})
	t.Run("parent rules apply to sub-projects only when enabled", func(t *testing.T) {
		db.LoadAndAssertFixtures(t)
		ts, rec := newNtfyServer(t)
		// Project 21 is a child of project 22, task 35 lives in 21.
		setupRoutingRules(t, 22, &ProjectNotificationSettings{Rules: []*ProjectNotificationRule{
			{Event: "task.updated", Channel: NotificationChannelNtfy},
		}}, ts.URL)
		event := &TaskUpdatedEvent{Task: &Task{ID: 35, ProjectID: 21}, Doer: doer}

		events.TestListener(t, event, &NotificationRouter{EventName: "task.updated"})
		assert.Empty(t, rec.messages)

		setupRoutingRules(t, 22, &ProjectNotificationSettings{IncludeChildren: true, Rules: []*ProjectNotificationRule{
			{Event: "task.updated", Channel: NotificationChannelNtfy},
		}}, ts.URL)
		events.TestListener(t, event, &NotificationRouter{EventName: "task.updated"})
		require.Len(t, rec.messages, 1)
		assert.Equal(t, "user-topic", rec.messages[0].Topic)
	})
	t.Run("reminders only reach the targeted user", func(t *testing.T) {
		db.LoadAndAssertFixtures(t)
		ts, rec := newNtfyServer(t)
		setupRoutingRules(t, 1, &ProjectNotificationSettings{Rules: []*ProjectNotificationRule{
			{Event: "task.reminder.fired", Channel: NotificationChannelNtfy},
		}}, ts.URL)
		task := &Task{ID: 1, Title: "task #1", ProjectID: 1}

		events.TestListener(t, &TaskReminderFiredEvent{Task: task, User: &user.User{ID: 2}, Project: &Project{ID: 1}}, &NotificationRouter{EventName: "task.reminder.fired"})
		assert.Empty(t, rec.messages)

		events.TestListener(t, &TaskReminderFiredEvent{Task: task, User: &user.User{ID: 1}, Project: &Project{ID: 1}}, &NotificationRouter{EventName: "task.reminder.fired"})
		require.Len(t, rec.messages, 1)
		assert.Equal(t, 4, rec.messages[0].Priority)
		assert.Equal(t, "Reminder for this task", rec.messages[0].Message)
	})
	t.Run("webhook rules dispatch a delivery to the user's webhook", func(t *testing.T) {
		db.LoadAndAssertFixtures(t)
		events.ClearDispatchedEvents()
		s := db.NewSession()
		hook := &Webhook{UserID: 1, OwnerID: 1, CreatedByID: 1, TargetURL: "https://example.com", Events: []string{}, IsEnabled: true}
		_, err := s.Insert(hook)
		require.NoError(t, err)
		require.NoError(t, s.Commit())
		s.Close()
		setupRoutingRules(t, 1, &ProjectNotificationSettings{Rules: []*ProjectNotificationRule{
			{Event: "task.updated", Channel: NotificationChannelWebhook, WebhookID: hook.ID},
		}}, "https://ntfy.invalid")

		events.TestListener(t, &TaskUpdatedEvent{Task: &Task{ID: 1, ProjectID: 1}, Doer: &user.User{ID: 1}}, &NotificationRouter{EventName: "task.updated"})

		dispatched := events.GetDispatchedEvents((&WebhookDeliveryEvent{}).Name())
		require.Len(t, dispatched, 1)
		delivery, ok := dispatched[0].(*WebhookDeliveryEvent)
		require.True(t, ok)
		assert.Equal(t, hook.ID, delivery.WebhookID)
		assert.Equal(t, "task.updated", delivery.Payload.EventName)
	})
}

func TestUserWebhookWithoutEvents(t *testing.T) {
	db.LoadAndAssertFixtures(t)
	s := db.NewSession()
	defer s.Close()
	u := &user.User{ID: 1}

	userHook := &Webhook{UserID: 1, TargetURL: "https://example.com"}
	require.NoError(t, userHook.Create(s, u))
	assert.NotNil(t, userHook.Events)

	projectHook := &Webhook{ProjectID: 1, TargetURL: "https://example.com"}
	err := projectHook.Create(s, u)
	require.Error(t, err)
	var validationErr ValidationHTTPError
	assert.ErrorAs(t, err, &validationErr)
}

func TestSendNtfyAuth(t *testing.T) {
	ts, rec := newNtfyServer(t)
	ctx := t.Context()

	require.NoError(t, SendNtfy(ctx, &NtfySettings{ServerURL: ts.URL, Topic: "t", Username: "kilian", Password: "pw", Token: "tk_ignored"}, "", &NtfyMessage{Message: "m"}))
	require.NoError(t, SendNtfy(ctx, &NtfySettings{ServerURL: ts.URL, Topic: "t", Token: "tk_abc"}, "", &NtfyMessage{Message: "m"}))
	require.NoError(t, SendNtfy(ctx, &NtfySettings{ServerURL: ts.URL, Topic: "t"}, "", &NtfyMessage{Message: "m"}))

	require.Len(t, rec.auth, 3)
	assert.Equal(t, "Basic a2lsaWFuOnB3", rec.auth[0], "basic auth wins over the token")
	assert.Equal(t, "Bearer tk_abc", rec.auth[1])
	assert.Empty(t, rec.auth[2])
}
