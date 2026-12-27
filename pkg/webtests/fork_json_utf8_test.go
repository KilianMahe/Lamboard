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

package webtests

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Go's JSON decoder silently replaces invalid UTF-8 with U+FFFD, which destroyed
// accents in comments posted as Windows-1252.
func TestJSONBodyWithInvalidUTF8Rejected(t *testing.T) {
	e, err := setupTestEnv()
	require.NoError(t, err)
	token := humaTokenFor(t, &testuser1)

	cases := []struct{ name, method, path, key, contentType string }{
		{
			name:   "v1 create",
			method: http.MethodPut,
			path:   "/api/v1/tasks/1/comments",
			key:    "comment",
		},
		{
			name:   "v1 update",
			method: http.MethodPost,
			path:   "/api/v1/tasks/1",
			key:    "title",
		},
		{
			name:   "v2 create",
			method: http.MethodPost,
			path:   "/api/v2/tasks/1/comments",
			key:    "comment",
		},
		{
			name:   "v2 update",
			method: http.MethodPut,
			path:   "/api/v2/tasks/1",
			key:    "title",
		},
		{
			name:        "v2 merge patch",
			method:      http.MethodPatch,
			path:        "/api/v2/tasks/1",
			key:         "title",
			contentType: "application/merge-patch+json",
		},
		{
			name:        "v2 patch as plain json",
			method:      http.MethodPatch,
			path:        "/api/v2/tasks/1",
			key:         "title",
			contentType: "application/json",
		},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			rec := humaRequest(t, e, c.method, c.path, `{"`+c.key+`":"R`+"\xe9"+`glages"}`, token, c.contentType)
			assert.Equal(t, http.StatusBadRequest, rec.Code, rec.Body.String())
			assert.Contains(t, rec.Body.String(), "UTF-8")
		})
		t.Run(c.name+" valid UTF-8", func(t *testing.T) {
			// The case name keeps each text distinct: a patch changing nothing answers 304.
			text := "Réglages d’été 🦙 � " + c.name
			rec := humaRequest(t, e, c.method, c.path, `{"`+c.key+`":"`+text+`"}`, token, c.contentType)
			assert.Less(t, rec.Code, 300, rec.Body.String())
			assert.Contains(t, rec.Body.String(), text)
		})
	}
	t.Run("v2 json patch", func(t *testing.T) {
		rec := humaRequest(t, e, http.MethodPatch, "/api/v2/tasks/1",
			`[{"op":"replace","path":"/title","value":"R`+"\xe9"+`glages"}]`, token, "application/json-patch+json")
		assert.Equal(t, http.StatusBadRequest, rec.Code, rec.Body.String())
		assert.Contains(t, rec.Body.String(), "UTF-8")
	})
}

func TestMCP_InvalidUTF8Rejected(t *testing.T) {
	c := newMCPClient(t, mcpFullToken)
	rec := c.post(`{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"projects_create","arguments":{"title":"R` + "\xe9" + `glages"}}}`)
	assert.Equal(t, http.StatusBadRequest, rec.Code, rec.Body.String())
	assert.Contains(t, rec.Body.String(), "UTF-8")
}
