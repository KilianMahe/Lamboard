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
	"sort"
	"testing"

	"code.vikunja.io/api/pkg/db"
	"code.vikunja.io/api/pkg/user"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Fork: an explicit sort_by orders the tasks inside each kanban bucket.
func TestForkKanban_SortInsideBuckets(t *testing.T) {
	db.LoadAndAssertFixtures(t)
	s := db.NewSession()
	defer s.Close()
	testuser := &user.User{ID: 1}

	tc := &TaskCollection{ProjectViewID: 4, ProjectID: 1, SortBy: []string{"title"}, OrderBy: []string{"asc"}}
	result, _, _, err := tc.ReadAll(s, testuser, "", -1, 0)
	require.NoError(t, err)
	buckets, ok := result.([]*Bucket)
	require.True(t, ok, "kanban view must return buckets")

	checked := 0
	for _, bucket := range buckets {
		titles := make([]string, 0, len(bucket.Tasks))
		for _, task := range bucket.Tasks {
			titles = append(titles, task.Title)
		}
		assert.True(t, sort.StringsAreSorted(titles), "bucket %d not sorted by title: %v", bucket.ID, titles)
		if len(titles) > 1 {
			checked++
		}
	}
	assert.Positive(t, checked, "at least one bucket must hold several tasks")
}
