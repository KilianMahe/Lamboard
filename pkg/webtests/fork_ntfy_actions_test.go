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
	"net/http/httptest"
	"strings"
	"testing"

	"code.vikunja.io/api/pkg/db"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestForkNtfyActions(t *testing.T) {
	e, err := setupTestEnv()
	require.NoError(t, err)

	const token = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQ"
	s := db.NewSession()
	defer s.Close()
	// Only the sha256 of the token is stored.
	_, err = s.Exec("INSERT INTO fork_ntfy_action_tokens (token_hash, user_id, task_id, action, used, expires_at, created) VALUES (?, 1, 1, 'done', ?, '2099-01-01 00:00:00', '2026-01-01 00:00:00')",
		"46a2199782c8827f0ac56f503be9d39efee97f40a736b92cc7d7c5f825cfd851", false)
	require.NoError(t, err)
	_, err = s.Exec("INSERT INTO fork_ntfy_settings (user_id, enabled, server_url, topic, default_priority, actions_enabled, created, updated) VALUES (1, ?, 'https://ntfy.sh', 't', 3, ?, '2026-01-01 00:00:00', '2026-01-01 00:00:00')", true, true)
	require.NoError(t, err)
	require.NoError(t, s.Commit())

	t.Run("unknown token", func(t *testing.T) {
		res := humaRequest(t, e, http.MethodPost, "/api/v2/ntfy-actions", `{"token":"nope"}`, "", "")
		assert.Equal(t, http.StatusNotFound, res.Code, res.Body.String())
	})
	t.Run("the token opens nothing else", func(t *testing.T) {
		res := humaRequest(t, e, http.MethodGet, "/api/v2/tasks/1", "", token, "")
		assert.Equal(t, http.StatusUnauthorized, res.Code)
	})
	t.Run("opening the address does nothing", func(t *testing.T) {
		res := humaRequest(t, e, http.MethodGet, "/api/v2/ntfy-actions", "", "", "")
		assert.GreaterOrEqual(t, res.Code, 400)
		db.AssertExists(t, "tasks", map[string]interface{}{"id": 1, "done": false}, false)
	})
	t.Run("the ntfy web app may call it, other routes stay closed", func(t *testing.T) {
		preflight := func(path string) *httptest.ResponseRecorder {
			req := httptest.NewRequest(http.MethodOptions, path, strings.NewReader(""))
			req.Header.Set("Origin", "https://ntfy.sh")
			req.Header.Set("Access-Control-Request-Method", http.MethodPost)
			req.Header.Set("Access-Control-Request-Headers", "content-type")
			rec := httptest.NewRecorder()
			e.ServeHTTP(rec, req)
			return rec
		}
		assert.Equal(t, "https://ntfy.sh", preflight("/api/v2/ntfy-actions").Header().Get("Access-Control-Allow-Origin"))
		assert.Empty(t, preflight("/api/v2/tasks").Header().Get("Access-Control-Allow-Origin"))
	})
	t.Run("completes the task without a login", func(t *testing.T) {
		res := humaRequest(t, e, http.MethodPost, "/api/v2/ntfy-actions", `{"token":"`+token+`"}`, "", "")
		require.Equal(t, http.StatusNoContent, res.Code, res.Body.String())
		db.AssertExists(t, "tasks", map[string]interface{}{"id": 1, "done": true}, false)
	})
}
