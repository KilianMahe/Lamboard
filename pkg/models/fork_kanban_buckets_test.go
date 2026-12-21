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

func TestForkNormalizeDefaultBuckets(t *testing.T) {
	t.Run("trims, drops empty titles and keeps the first flags", func(t *testing.T) {
		got := forkNormalizeDefaultBuckets([]forkDefaultBucket{
			{Title: "  À faire "},
			{Title: ""},
			{Title: "En cours", Default: true},
			{Title: "Revue", Default: true},
			{Title: "Fait", Done: true},
			{Title: "Archivé", Done: true},
		})
		assert.Equal(t, []forkDefaultBucket{
			{Title: "À faire"},
			{Title: "En cours", Default: true},
			{Title: "Revue"},
			{Title: "Fait", Done: true},
			{Title: "Archivé"},
		}, got)
	})

	t.Run("first column is the default when none is flagged", func(t *testing.T) {
		got := forkNormalizeDefaultBuckets([]forkDefaultBucket{{Title: "A"}, {Title: "B"}})
		assert.True(t, got[0].Default)
		assert.False(t, got[1].Default)
	})

	t.Run("nothing usable gives nil", func(t *testing.T) {
		assert.Nil(t, forkNormalizeDefaultBuckets([]forkDefaultBucket{{Title: "  "}}))
		assert.Nil(t, forkNormalizeDefaultBuckets(nil))
	})

	t.Run("caps the number of columns", func(t *testing.T) {
		many := make([]forkDefaultBucket, 30)
		for i := range many {
			many[i].Title = "c"
		}
		assert.Len(t, forkNormalizeDefaultBuckets(many), forkKanbanMaxDefaultBuckets)
	})
}

func TestForkParseDefaultBuckets(t *testing.T) {
	assert.Nil(t, forkParseDefaultBuckets(nil))
	assert.Nil(t, forkParseDefaultBuckets(map[string]interface{}{"other": true}))
	assert.Nil(t, forkParseDefaultBuckets(map[string]interface{}{forkKanbanDefaultBucketsKey: "oops"}))
	got := forkParseDefaultBuckets(map[string]interface{}{
		forkKanbanDefaultBucketsKey: []interface{}{
			map[string]interface{}{"title": "A"},
			map[string]interface{}{"title": "B", "done": true},
		},
	})
	assert.Equal(t, []forkDefaultBucket{{Title: "A", Default: true}, {Title: "B", Done: true}}, got)
	got = forkParseDefaultBuckets(`{"fork_kanban_default_buckets":[{"title":"X"}]}`)
	assert.Equal(t, []forkDefaultBucket{{Title: "X", Default: true}}, got)
}

func TestForkKanbanUsesUserDefaultBuckets(t *testing.T) {
	db.LoadAndAssertFixtures(t)
	s := db.NewSession()
	defer s.Close()

	_, err := s.ID(1).Cols("frontend_settings").Update(&user.User{FrontendSettings: `{"fork_kanban_default_buckets":[{"title":"À faire"},{"title":"En cours","default":true},{"title":"Revue"},{"title":"Fait","done":true}]}`})
	require.NoError(t, err)

	view := &ProjectView{
		ID:                      1,
		ProjectID:               1,
		Title:                   "List",
		ViewKind:                ProjectViewKindKanban,
		BucketConfigurationMode: BucketConfigurationModeNone,
	}
	require.NoError(t, view.Update(s, &user.User{ID: 1}))
	require.NoError(t, s.Commit())

	s2 := db.NewSession()
	defer s2.Close()
	buckets := []*Bucket{}
	require.NoError(t, s2.Where("project_view_id = ?", view.ID).OrderBy("position asc").Find(&buckets))
	require.Len(t, buckets, 4)
	titles := []string{}
	for _, b := range buckets {
		titles = append(titles, b.Title)
	}
	assert.Equal(t, []string{"À faire", "En cours", "Revue", "Fait"}, titles)
	assert.Equal(t, buckets[1].ID, view.DefaultBucketID)
	assert.Equal(t, buckets[3].ID, view.DoneBucketID)
}
