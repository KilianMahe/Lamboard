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

	"code.vikunja.io/api/pkg/db"
	"code.vikunja.io/api/pkg/user"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestProjectPreferences(t *testing.T) {
	u := &user.User{ID: 1}

	t.Run("store, change and reset", func(t *testing.T) {
		db.LoadAndAssertFixtures(t)
		s := db.NewSession()
		defer s.Close()

		prefs, err := ListProjectPreferences(s, u.ID)
		require.NoError(t, err)
		assert.Empty(t, prefs)

		saved, err := SaveProjectPreferences(s, u, 1, &ProjectPreferences{HideCalendar: true})
		require.NoError(t, err)
		assert.True(t, saved.HideCalendar)
		assert.False(t, saved.HideFromOverview)

		_, err = SaveProjectPreferences(s, u, 1, &ProjectPreferences{HideFromOverview: true})
		require.NoError(t, err)
		prefs, err = ListProjectPreferences(s, u.ID)
		require.NoError(t, err)
		require.Len(t, prefs, 1)
		assert.Equal(t, int64(1), prefs[0].ProjectID)
		assert.False(t, prefs[0].HideCalendar)
		assert.True(t, prefs[0].HideFromOverview)

		// Back to the defaults: nothing left to store.
		_, err = SaveProjectPreferences(s, u, 1, &ProjectPreferences{})
		require.NoError(t, err)
		prefs, err = ListProjectPreferences(s, u.ID)
		require.NoError(t, err)
		assert.Empty(t, prefs)
	})

	t.Run("choices are personal", func(t *testing.T) {
		db.LoadAndAssertFixtures(t)
		s := db.NewSession()
		defer s.Close()

		_, err := SaveProjectPreferences(s, u, 1, &ProjectPreferences{HideFromOverview: true})
		require.NoError(t, err)
		prefs, err := ListProjectPreferences(s, 2)
		require.NoError(t, err)
		assert.Empty(t, prefs)
	})

	t.Run("needs read access", func(t *testing.T) {
		db.LoadAndAssertFixtures(t)
		s := db.NewSession()
		defer s.Close()

		// Project 2 belongs to user 3 and is not shared with user 1.
		_, err := SaveProjectPreferences(s, u, 2, &ProjectPreferences{HideCalendar: true})
		require.Error(t, err)
		assert.True(t, IsErrGenericForbidden(err))
	})

	t.Run("unknown project", func(t *testing.T) {
		db.LoadAndAssertFixtures(t)
		s := db.NewSession()
		defer s.Close()

		_, err := SaveProjectPreferences(s, u, 99999, &ProjectPreferences{HideCalendar: true})
		require.Error(t, err)
	})
}
