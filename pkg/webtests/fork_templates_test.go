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
	"encoding/json"
	"fmt"
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestForkTemplates(t *testing.T) {
	e, err := setupTestEnv()
	require.NoError(t, err)
	token := humaTokenFor(t, &testuser1)

	request := func(method, path, body string) (int, string) {
		res := humaRequest(t, e, method, "/api/v2"+path, body, token, "")
		return res.Code, res.Body.String()
	}

	code, body := request(http.MethodPost, "/templates", `{"kind":"project","source_id":1,"title":"Weekly"}`)
	require.Equal(t, http.StatusCreated, code, body)
	var template struct {
		ID        int64 `json:"id"`
		TaskCount int64 `json:"task_count"`
	}
	require.NoError(t, json.Unmarshal([]byte(body), &template))
	assert.NotZero(t, template.TaskCount)
	path := fmt.Sprintf("/templates/%d", template.ID)

	code, body = request(http.MethodGet, "/templates", "")
	require.Equal(t, http.StatusOK, code, body)
	assert.Contains(t, body, `"title":"Weekly"`)
	assert.NotContains(t, body, `"tasks"`)

	// What was read can be sent back, which the synthesised PATCH relies on.
	code, body = request(http.MethodGet, path, "")
	require.Equal(t, http.StatusOK, code, body)
	code, body = request(http.MethodPut, path, body)
	require.Equal(t, http.StatusOK, code, body)
	res := humaRequest(t, e, http.MethodPatch, "/api/v2"+path, `{"title":"Monthly"}`, token, "application/merge-patch+json")
	require.Equal(t, http.StatusOK, res.Code, res.Body.String())
	assert.Contains(t, res.Body.String(), `"title":"Monthly"`)
	assert.Contains(t, res.Body.String(), fmt.Sprintf(`"task_count":%d`, template.TaskCount))

	code, body = request(http.MethodPost, path+"/use", `{"title":"January","start_date":"2027-01-01"}`)
	require.Equal(t, http.StatusCreated, code, body)
	assert.Contains(t, body, `"task_id":0`)
	code, body = request(http.MethodPost, path+"/use", `{"start_date":"tomorrow"}`)
	assert.Equal(t, http.StatusUnprocessableEntity, code, body)

	code, body = request(http.MethodPost, path+"/replace", `{"kind":"project","source_id":2}`)
	require.Equal(t, http.StatusForbidden, code, body)
	code, body = request(http.MethodPost, "/templates", `{"kind":"list","source_id":1}`)
	assert.Equal(t, http.StatusUnprocessableEntity, code, body)

	other := humaTokenFor(t, &testuser15)
	res = humaRequest(t, e, http.MethodGet, "/api/v2"+path, "", other, "")
	assert.Equal(t, http.StatusNotFound, res.Code)

	code, body = request(http.MethodDelete, path, "")
	require.Equal(t, http.StatusNoContent, code, body)
	code, _ = request(http.MethodGet, path, "")
	assert.Equal(t, http.StatusNotFound, code)
}
