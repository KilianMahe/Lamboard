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

func TestForkTaskEstimates(t *testing.T) {
	e, err := setupTestEnv()
	require.NoError(t, err)
	token := humaTokenFor(t, &testuser1)

	request := func(method, path, body string) (int, string) {
		res := humaRequest(t, e, method, "/api/v2"+path, body, token, "")
		return res.Code, res.Body.String()
	}

	code, body := request(http.MethodPut, "/tasks/1/estimate", `{"minutes":150}`)
	require.Equal(t, http.StatusOK, code, body)
	assert.Contains(t, body, `"minutes":150`)

	code, body = request(http.MethodGet, "/task-estimates", "")
	require.Equal(t, http.StatusOK, code, body)
	assert.Contains(t, body, `{"task_id":1,"minutes":150}`)

	code, body = request(http.MethodPut, "/tasks/1/estimate", `{"minutes":60001}`)
	assert.Equal(t, http.StatusUnprocessableEntity, code, body)
	code, body = request(http.MethodPut, "/tasks/34/estimate", `{"minutes":10}`)
	assert.Equal(t, http.StatusForbidden, code, body)
	code, body = request(http.MethodGet, "/tasks/99999/estimate", "")
	assert.Equal(t, http.StatusNotFound, code, body)

	// The task itself, which the frozen v1 shares, stays as it was.
	code, body = request(http.MethodGet, "/tasks/1", "")
	require.Equal(t, http.StatusOK, code)
	assert.NotContains(t, body, "minutes")

	code, body = request(http.MethodPut, "/tasks/1/estimate", `{"minutes":0}`)
	require.Equal(t, http.StatusOK, code, body)
	code, body = request(http.MethodGet, "/tasks/1/estimate", "")
	require.Equal(t, http.StatusOK, code)
	assert.Contains(t, body, `"minutes":0`)
}
