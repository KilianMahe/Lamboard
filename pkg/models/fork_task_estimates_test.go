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
	"testing"
	"time"

	"code.vikunja.io/api/pkg/db"
	"code.vikunja.io/api/pkg/events"
	"code.vikunja.io/api/pkg/user"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"xorm.io/xorm"
)

func listedEstimates(t *testing.T, s *xorm.Session, u *user.User) map[int64]int64 {
	t.Helper()
	estimates, err := ListTaskEstimates(s, u)
	require.NoError(t, err)
	minutes := make(map[int64]int64, len(estimates))
	for _, estimate := range estimates {
		minutes[estimate.TaskID] = estimate.Minutes
	}
	return minutes
}

func TestTaskEstimate(t *testing.T) {
	u := &user.User{ID: 1}

	t.Run("store, change and remove", func(t *testing.T) {
		db.LoadAndAssertFixtures(t)
		s := db.NewSession()
		defer s.Close()

		none, err := GetTaskEstimate(s, u, 1)
		require.NoError(t, err)
		assert.Equal(t, int64(1), none.TaskID)
		assert.Zero(t, none.Minutes)

		_, err = SaveTaskEstimate(s, u, 1, 90)
		require.NoError(t, err)
		assert.Equal(t, map[int64]int64{1: 90}, listedEstimates(t, s, u))

		_, err = SaveTaskEstimate(s, u, 1, 45)
		require.NoError(t, err)
		stored, err := GetTaskEstimate(s, u, 1)
		require.NoError(t, err)
		assert.Equal(t, int64(45), stored.Minutes)

		_, err = SaveTaskEstimate(s, u, 1, 0)
		require.NoError(t, err)
		assert.Empty(t, listedEstimates(t, s, u))
	})

	t.Run("announces the change without a task event", func(t *testing.T) {
		db.LoadAndAssertFixtures(t)
		events.ClearDispatchedEvents()
		s := db.NewSession()
		defer s.Close()

		_, err := SaveTaskEstimate(s, u, 1, 90)
		require.NoError(t, err)
		require.NoError(t, s.Commit())
		events.DispatchPending(t.Context(), s)
		events.AssertDispatched(t, &ProjectContentChangedEvent{})
		assert.Zero(t, events.CountDispatchedEvents((&TaskUpdatedEvent{}).Name()))

		_, err = SaveTaskEstimate(s, u, 1, 0)
		require.NoError(t, err)
		require.NoError(t, s.Commit())
	})

	t.Run("refuses values out of range", func(t *testing.T) {
		db.LoadAndAssertFixtures(t)
		s := db.NewSession()
		defer s.Close()

		_, err := SaveTaskEstimate(s, u, 1, -1)
		require.Error(t, err)
		_, err = SaveTaskEstimate(s, u, 1, MaxTaskEstimateMinutes+1)
		require.Error(t, err)
	})

	t.Run("needs access to the task", func(t *testing.T) {
		db.LoadAndAssertFixtures(t)
		s := db.NewSession()
		defer s.Close()

		// Task 34 is in a project user 1 has no access to.
		_, err := GetTaskEstimate(s, u, 34)
		require.Error(t, err)
		assert.True(t, IsErrGenericForbidden(err))
		_, err = SaveTaskEstimate(s, u, 34, 30)
		require.Error(t, err)
		assert.True(t, IsErrGenericForbidden(err))

		_, err = s.Insert(&TaskEstimate{
			TaskID:  34,
			Minutes: 30,
		})
		require.NoError(t, err)
		assert.Empty(t, listedEstimates(t, s, u))
	})

	t.Run("read access is not enough to change it", func(t *testing.T) {
		db.LoadAndAssertFixtures(t)
		s := db.NewSession()
		defer s.Close()

		// Task 15 is in a project shared read only with user 1 through a team.
		_, err := GetTaskEstimate(s, u, 15)
		require.NoError(t, err)
		_, err = SaveTaskEstimate(s, u, 15, 30)
		require.Error(t, err)
		assert.True(t, IsErrGenericForbidden(err))
	})

	t.Run("lists done tasks for a week, and no deleted ones", func(t *testing.T) {
		db.LoadAndAssertFixtures(t)
		s := db.NewSession()
		defer s.Close()

		for _, id := range []int64{1, 3, 4} {
			_, err := SaveTaskEstimate(s, u, id, 30)
			require.NoError(t, err)
		}
		_, err := s.ID(1).Cols("done", "done_at").Update(&Task{
			Done:   true,
			DoneAt: time.Now().Add(-time.Hour),
		})
		require.NoError(t, err)
		_, err = s.ID(3).Cols("done", "done_at").Update(&Task{
			Done:   true,
			DoneAt: time.Now().Add(-8 * 24 * time.Hour),
		})
		require.NoError(t, err)
		assert.Equal(t, map[int64]int64{1: 30, 4: 30}, listedEstimates(t, s, u))

		_, err = s.ID(4).Delete(&Task{})
		require.NoError(t, err)
		assert.Equal(t, map[int64]int64{1: 30}, listedEstimates(t, s, u))
	})

	t.Run("follows a duplicated task and goes with a purged one", func(t *testing.T) {
		db.LoadAndAssertFixtures(t)
		s := db.NewSession()
		defer s.Close()

		_, err := SaveTaskEstimate(s, u, 1, 90)
		require.NoError(t, err)
		duplicate := &TaskDuplicate{TaskID: 1}
		require.NoError(t, duplicate.Create(s, u))
		assert.Equal(t, map[int64]int64{1: 90, duplicate.Task.ID: 90}, listedEstimates(t, s, u))

		require.NoError(t, deleteTaskEstimate(s, duplicate.Task.ID))
		assert.Equal(t, map[int64]int64{1: 90}, listedEstimates(t, s, u))
	})
}
