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

package websocket

import (
	"testing"
	"time"

	"code.vikunja.io/api/pkg/events"
	"code.vikunja.io/api/pkg/models"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"xorm.io/xorm"
)

func projectConn(userID int64) *Connection {
	return &Connection{
		userID:        userID,
		subscriptions: map[string]bool{projectChangedEvent: true},
		send:          make(chan OutgoingMessage, 16),
	}
}

// The window never elapses here, so each test decides when to flush.
func newTestProjectListener() *ProjectChangeListener {
	return &ProjectChangeListener{collector: newProjectChangeCollector(time.Hour)}
}

func receivedChange(t *testing.T, conn *Connection) *ProjectChange {
	t.Helper()
	require.Len(t, conn.send, 1)
	msg := <-conn.send
	assert.Equal(t, projectChangedEvent, msg.Event)
	change, ok := msg.Data.(*ProjectChange)
	require.True(t, ok)
	return change
}

// Fixtures: project 3 is owned by user 3 and shared with user 1; user 13 has no access to it.
func TestProjectChangeListener(t *testing.T) {
	t.Run("announces a task change to everyone with access and nobody else", func(t *testing.T) {
		setupDBTest(t)
		InitHub()
		owner, member, stranger := projectConn(3), projectConn(1), projectConn(13)
		for _, conn := range []*Connection{owner, member, stranger} {
			GetHub().Register(conn)
		}

		l := newTestProjectListener()
		events.TestListener(t, &models.TaskUpdatedEvent{Task: &models.Task{ID: 32, ProjectID: 3}}, l)
		l.collector.flush()

		for _, conn := range []*Connection{owner, member} {
			assert.Equal(t, &ProjectChange{
				ProjectID: 3,
				TaskIDs:   []int64{32},
			}, receivedChange(t, conn))
		}
		assert.Empty(t, stranger.send)
	})

	t.Run("stops once access is revoked", func(t *testing.T) {
		s := setupDBTest(t)
		InitHub()
		member := projectConn(1)
		GetHub().Register(member)

		l := newTestProjectListener()
		events.TestListener(t, &models.TaskUpdatedEvent{Task: &models.Task{ID: 32, ProjectID: 3}}, l)
		unshareProject(t, s, 3, 1)
		require.NoError(t, s.Commit())
		l.collector.flush()

		assert.Empty(t, member.send)
	})

	t.Run("tells people a project they could read was deleted", func(t *testing.T) {
		s := setupDBTest(t)
		InitHub()
		owner, member, stranger := projectConn(3), projectConn(1), projectConn(13)
		for _, conn := range []*Connection{owner, member, stranger} {
			GetHub().Register(conn)
		}
		_, err := s.ID(3).Delete(&models.Project{})
		require.NoError(t, err)
		require.NoError(t, s.Commit())

		l := newTestProjectListener()
		events.TestListener(t, &models.ProjectDeletedEvent{Project: &models.Project{ID: 3}}, l)
		l.collector.flush()

		assert.True(t, receivedChange(t, owner).Layout)
		assert.True(t, receivedChange(t, member).Layout)
		assert.Empty(t, stranger.send)
	})

	t.Run("tells people who just lost access", func(t *testing.T) {
		s := setupDBTest(t)
		InitHub()
		former, stranger := projectConn(1), projectConn(13)
		GetHub().Register(former)
		GetHub().Register(stranger)
		unshareProject(t, s, 3, 1)
		require.NoError(t, s.Commit())

		l := newTestProjectListener()
		events.TestListener(t, &models.ProjectContentChangedEvent{
			ProjectID:     3,
			FormerUserIDs: []int64{1},
		}, l)
		l.collector.flush()

		assert.True(t, receivedChange(t, former).Layout)
		assert.Empty(t, stranger.send)
	})

	t.Run("merges a burst into one message per project", func(t *testing.T) {
		setupDBTest(t)
		InitHub()
		owner := projectConn(3)
		GetHub().Register(owner)

		l := newTestProjectListener()
		for id := int64(1); id <= 100; id++ {
			events.TestListener(t, &models.TaskUpdatedEvent{Task: &models.Task{ID: id, ProjectID: 3}}, l)
		}
		events.TestListener(t, &models.ProjectContentChangedEvent{ProjectID: 3}, l)
		l.collector.flush()

		change := receivedChange(t, owner)
		assert.Len(t, change.TaskIDs, 100)
		assert.True(t, change.Layout)
	})

	t.Run("announces both sides of a relation", func(t *testing.T) {
		setupDBTest(t)
		InitHub()
		owner := projectConn(1)
		GetHub().Register(owner)

		l := newTestProjectListener()
		events.TestListener(t, &models.TaskRelationCreatedEvent{
			Task: &models.Task{
				ID:        32,
				ProjectID: 3,
			},
			Relation: &models.TaskRelation{
				TaskID:      32,
				OtherTaskID: 1,
			},
		}, l)
		l.collector.flush()

		require.Len(t, owner.send, 2)
		taskIDs := map[int64][]int64{}
		for range 2 {
			change := (<-owner.send).Data.(*ProjectChange)
			taskIDs[change.ProjectID] = change.TaskIDs
		}
		assert.Equal(t, map[int64][]int64{
			1: {1},
			3: {32},
		}, taskIDs)
	})

	t.Run("flushes on its own when the window ends", func(t *testing.T) {
		setupDBTest(t)
		InitHub()
		owner := projectConn(3)
		GetHub().Register(owner)

		l := &ProjectChangeListener{collector: newProjectChangeCollector(time.Millisecond)}
		events.TestListener(t, &models.ProjectContentChangedEvent{ProjectID: 3}, l)

		require.Eventually(t, func() bool { return len(owner.send) == 1 }, 5*time.Second, 5*time.Millisecond)
	})

	t.Run("skips connections which did not subscribe", func(t *testing.T) {
		setupDBTest(t)
		InitHub()
		conn := notificationConn(3)
		GetHub().Register(conn)

		l := newTestProjectListener()
		events.TestListener(t, &models.ProjectContentChangedEvent{ProjectID: 3}, l)
		l.collector.flush()

		assert.Empty(t, conn.send)
	})
}

// The flush runs on a timer goroutine: a panic there would stop the server.
func TestProjectChangeFlushSurvivesDatabaseOutage(t *testing.T) {
	unreachable, err := xorm.NewEngine("sqlite3", "file:flush-outage?mode=memory")
	require.NoError(t, err)
	require.NoError(t, unreachable.Close())

	for name, open := range map[string]func() *xorm.Session{
		"queries fail":   func() *xorm.Session { return unreachable.NewSession() },
		"opening panics": func() *xorm.Session { panic("database unreachable") },
	} {
		t.Run(name, func(t *testing.T) {
			setupDBTest(t)
			InitHub()
			owner := projectConn(3)
			GetHub().Register(owner)
			l := newTestProjectListener()
			event := &models.ProjectContentChangedEvent{
				ProjectID: 3,
				TaskID:    32,
			}

			working := newFlushSession
			t.Cleanup(func() { newFlushSession = working })
			newFlushSession = open
			events.TestListener(t, event, l)
			assert.NotPanics(t, l.collector.flush)
			assert.Empty(t, owner.send)

			newFlushSession = working
			events.TestListener(t, event, l)
			l.collector.flush()
			assert.Equal(t, []int64{32}, receivedChange(t, owner).TaskIDs)
		})
	}
}
