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
	"strings"
	"unicode/utf8"

	"code.vikunja.io/api/pkg/user"
	"code.vikunja.io/api/pkg/web"

	"xorm.io/xorm"
)

// Fork (ticket #32): each user can choose the columns created in a new kanban view, stored in
// their frontend settings under forkKanbanDefaultBucketsKey.

const (
	forkKanbanDefaultBucketsKey = "fork_kanban_default_buckets"
	forkKanbanMaxDefaultBuckets = 20
	forkKanbanMaxBucketTitle    = 250
)

// forkDefaultBucket is one column of the user's default kanban layout.
type forkDefaultBucket struct {
	Title string `json:"title"`
	// Default marks the column new tasks go to.
	Default bool `json:"default"`
	// Done marks the column that marks tasks as done.
	Done bool `json:"done"`
}

func forkUpstreamDefaultBuckets() []forkDefaultBucket {
	return []forkDefaultBucket{
		{Title: "To-Do", Default: true},
		{Title: "Doing"},
		{Title: "Done", Done: true},
	}
}

// forkNormalizeDefaultBuckets cleans the stored list. It returns nil when nothing usable is left.
func forkNormalizeDefaultBuckets(raw []forkDefaultBucket) []forkDefaultBucket {
	out := make([]forkDefaultBucket, 0, len(raw))
	hasDefault, hasDone := false, false
	for _, b := range raw {
		title := strings.TrimSpace(b.Title)
		if title == "" {
			continue
		}
		if utf8.RuneCountInString(title) > forkKanbanMaxBucketTitle {
			title = string([]rune(title)[:forkKanbanMaxBucketTitle])
		}
		b.Title = title
		// Only the first flagged column counts.
		if b.Default && hasDefault {
			b.Default = false
		}
		if b.Done && hasDone {
			b.Done = false
		}
		hasDefault = hasDefault || b.Default
		hasDone = hasDone || b.Done
		out = append(out, b)
		if len(out) == forkKanbanMaxDefaultBuckets {
			break
		}
	}
	if len(out) == 0 {
		return nil
	}
	if !hasDefault {
		out[0].Default = true
	}
	return out
}

// forkParseDefaultBuckets reads the list from a user's frontend settings (any JSON-like value).
func forkParseDefaultBuckets(frontendSettings interface{}) []forkDefaultBucket {
	if frontendSettings == nil {
		return nil
	}
	var settings map[string]json.RawMessage
	switch v := frontendSettings.(type) {
	case string:
		if json.Unmarshal([]byte(v), &settings) != nil {
			return nil
		}
	case []byte:
		if json.Unmarshal(v, &settings) != nil {
			return nil
		}
	default:
		encoded, err := json.Marshal(v)
		if err != nil || json.Unmarshal(encoded, &settings) != nil {
			return nil
		}
	}
	raw, ok := settings[forkKanbanDefaultBucketsKey]
	if !ok {
		return nil
	}
	var buckets []forkDefaultBucket
	if json.Unmarshal(raw, &buckets) != nil {
		return nil
	}
	return forkNormalizeDefaultBuckets(buckets)
}

// forkDefaultBucketsFor returns the columns to create for a new kanban view made by a.
// It falls back to upstream's To-Do / Doing / Done.
func forkDefaultBucketsFor(s *xorm.Session, a web.Auth) []forkDefaultBucket {
	if u, ok := a.(*user.User); ok && u != nil && u.ID > 0 {
		if full, err := user.GetUserByID(s, u.ID); err == nil {
			if buckets := forkParseDefaultBuckets(full.FrontendSettings); buckets != nil {
				return buckets
			}
		}
	}
	return forkUpstreamDefaultBuckets()
}
