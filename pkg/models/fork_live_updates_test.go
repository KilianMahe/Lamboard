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
	"testing"

	"code.vikunja.io/api/pkg/db"
	"code.vikunja.io/api/pkg/events"
	"code.vikunja.io/api/pkg/user"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"xorm.io/xorm"
)

func dispatchedContentChanges(t *testing.T, change func(s *xorm.Session, u *user.User) error) []events.Event {
	t.Helper()
	db.LoadAndAssertFixtures(t)
	events.ClearDispatchedEvents()
	s := db.NewSession()
	defer s.Close()

	require.NoError(t, change(s, &user.User{ID: 1}))
	require.NoError(t, s.Commit())
	events.DispatchPending(context.Background(), s)
	return events.GetDispatchedEvents((&ProjectContentChangedEvent{}).Name())
}

func TestProjectContentChangedEvent(t *testing.T) {
	layoutChanged := &ProjectContentChangedEvent{ProjectID: 1}

	t.Run("bucket created", func(t *testing.T) {
		got := dispatchedContentChanges(t, func(s *xorm.Session, u *user.User) error {
			return (&Bucket{
				Title:         "new",
				ProjectID:     1,
				ProjectViewID: 4,
			}).Create(s, u)
		})
		assert.Equal(t, []events.Event{layoutChanged}, got)
	})

	t.Run("bucket updated", func(t *testing.T) {
		got := dispatchedContentChanges(t, func(s *xorm.Session, u *user.User) error {
			return (&Bucket{
				ID:            1,
				Title:         "renamed",
				ProjectID:     1,
				ProjectViewID: 4,
			}).Update(s, u)
		})
		assert.Equal(t, []events.Event{layoutChanged}, got)
	})

	t.Run("bucket deleted", func(t *testing.T) {
		got := dispatchedContentChanges(t, func(s *xorm.Session, u *user.User) error {
			return (&Bucket{
				ID:            2,
				ProjectID:     1,
				ProjectViewID: 4,
			}).Delete(s, u)
		})
		assert.Contains(t, got, layoutChanged)
	})

	t.Run("task moved to another project names the old one", func(t *testing.T) {
		got := dispatchedContentChanges(t, func(s *xorm.Session, u *user.User) error {
			return (&Task{
				ID:        1,
				Title:     "moved",
				ProjectID: 38,
			}).Update(s, u)
		})
		assert.Equal(t, []events.Event{&ProjectContentChangedEvent{
			ProjectID: 1,
			TaskID:    1,
		}}, got)
	})

	t.Run("saved filter deleted names its owner", func(t *testing.T) {
		got := dispatchedContentChanges(t, func(s *xorm.Session, u *user.User) error {
			return (&SavedFilter{
				ID:      1,
				OwnerID: 1,
			}).Delete(s, u)
		})
		assert.Equal(t, []events.Event{&ProjectContentChangedEvent{
			ProjectID:     -2,
			FormerUserIDs: []int64{1},
		}}, got)
	})

	t.Run("project unshared names the user", func(t *testing.T) {
		got := dispatchedContentChanges(t, func(s *xorm.Session, u *user.User) error {
			return (&ProjectUser{
				Username:  "user1",
				ProjectID: 3,
			}).Delete(s, u)
		})
		assert.Equal(t, []events.Event{&ProjectContentChangedEvent{
			ProjectID:     3,
			FormerUserIDs: []int64{1},
		}}, got)
	})

	t.Run("task updated in place", func(t *testing.T) {
		got := dispatchedContentChanges(t, func(s *xorm.Session, u *user.User) error {
			return (&Task{
				ID:        1,
				Title:     "renamed",
				ProjectID: 1,
			}).Update(s, u)
		})
		assert.Empty(t, got)
	})
}
