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
	"net/http"
	"path/filepath"
	"testing"

	"code.vikunja.io/api/pkg/audit"
	"code.vikunja.io/api/pkg/config"
	"code.vikunja.io/api/pkg/db"
	"code.vikunja.io/api/pkg/license"
	"code.vikunja.io/api/pkg/log"
	"code.vikunja.io/api/pkg/user"

	"github.com/labstack/echo/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type logPageResponse struct {
	Items []struct {
		Message string `json:"message"`
		Level   string `json:"level"`
	} `json:"items"`
	Next string `json:"next"`
}

type auditPageResponse struct {
	Enabled bool `json:"enabled"`
	Items   []struct {
		Action     string `json:"action"`
		ActorName  string `json:"actor_name"`
		TargetName string `json:"target_name"`
		TargetID   int64  `json:"target_id"`
	} `json:"items"`
	Next string `json:"next"`
}

func setupAdminLogsTest(t *testing.T) (*echo.Echo, *user.User) {
	t.Helper()
	e, err := setupTestEnv()
	require.NoError(t, err)
	license.ResetForTests()
	log.ConfigureStandardLogger(true, "stderr", t.TempDir(), "INFO", "text")
	t.Cleanup(log.InitLogger)
	return e, promoteToAdmin(t, 1)
}

func enableAuditForTest(t *testing.T) {
	t.Helper()
	config.AuditEnabled.Set(true)
	config.AuditLogfile.Set(filepath.Join(t.TempDir(), "audit.log"))
	require.NoError(t, audit.Init())
	t.Cleanup(func() {
		audit.Close()
		config.AuditEnabled.Set(false)
		config.AuditLogfile.Set("")
	})
}

func getJSON[T any](t *testing.T, e *echo.Echo, u *user.User, path string) (out T) {
	t.Helper()
	res := adminReq(t, e, http.MethodGet, path, u, "")
	require.Equal(t, http.StatusOK, res.Code, res.Body.String())
	require.NoError(t, json.Unmarshal(res.Body.Bytes(), &out))
	return out
}

func TestForkAdminLogs_OnlyForAdmins(t *testing.T) {
	e, _ := setupAdminLogsTest(t)
	s := db.NewSession()
	defer s.Close()
	other, err := user.GetUserByID(s, 2)
	require.NoError(t, err)

	for _, path := range []string{"", "/download", "/audit", "/audit/download"} {
		assert.Equal(t, http.StatusNotFound, adminReq(t, e, http.MethodGet, "/api/v2/admin/logs"+path, other, "").Code, path)
		assert.Equal(t, http.StatusUnauthorized, adminReq(t, e, http.MethodGet, "/api/v2/admin/logs"+path, nil, "").Code, path)
	}
}

func TestForkAdminLogs_Server(t *testing.T) {
	e, admin := setupAdminLogsTest(t)
	log.Info("fork-logs-test one")
	log.Error("fork-logs-test two password=hunter2")
	log.Info("fork-logs-test three")

	page := getJSON[logPageResponse](t, e, admin, "/api/v2/admin/logs?q=fork-logs-test&per_page=2")
	require.Len(t, page.Items, 2)
	assert.Equal(t, "fork-logs-test three", page.Items[0].Message)
	assert.Equal(t, "fork-logs-test two password=[REDACTED]", page.Items[1].Message)
	require.NotEmpty(t, page.Next)

	page = getJSON[logPageResponse](t, e, admin, "/api/v2/admin/logs?q=fork-logs-test&per_page=2&before="+page.Next)
	require.Len(t, page.Items, 1)
	assert.Empty(t, page.Next)

	page = getJSON[logPageResponse](t, e, admin, "/api/v2/admin/logs?q=fork-logs-test&level=warning")
	require.Len(t, page.Items, 1)
	page = getJSON[logPageResponse](t, e, admin, "/api/v2/admin/logs?q=fork-logs-test&to=2020-01-01T00:00:00Z")
	assert.Empty(t, page.Items)

	res := adminReq(t, e, http.MethodGet, "/api/v2/admin/logs/download?q=fork-logs-test&level=error", admin, "")
	require.Equal(t, http.StatusOK, res.Code)
	assert.Contains(t, res.Header().Get("Content-Type"), "text/plain")
	assert.Contains(t, res.Header().Get("Content-Disposition"), "lamboard-logs.txt")
	assert.Regexp(t, `^\S+ ERROR \[server\] fork-logs-test two password=\[REDACTED\]\n$`, res.Body.String())

	res = adminReq(t, e, http.MethodGet, "/api/v2/admin/logs?level=loud", admin, "")
	assert.Equal(t, http.StatusUnprocessableEntity, res.Code)
}

func TestForkAdminLogs_AuditDisabled(t *testing.T) {
	e, admin := setupAdminLogsTest(t)
	page := getJSON[auditPageResponse](t, e, admin, "/api/v2/admin/logs/audit")
	assert.False(t, page.Enabled)
	assert.Empty(t, page.Items)
}

func TestForkAdminLogs_Audit(t *testing.T) {
	e, admin := setupAdminLogsTest(t)
	enableAuditForTest(t)
	for _, entry := range []*audit.Entry{
		{Action: audit.ActionTaskCreated, Actor: audit.UserActor(1), Target: audit.TaskTarget(1)},
		{Action: audit.ActionLoginFailed, Actor: audit.UserActor(2), Target: audit.UserTarget(2), Outcome: audit.OutcomeFailure},
		{Action: audit.ActionTaskDeleted, Actor: audit.UserActor(9999), Target: audit.TaskTarget(2)},
	} {
		require.NoError(t, audit.WriteAuditEvent(entry))
	}

	page := getJSON[auditPageResponse](t, e, admin, "/api/v2/admin/logs/audit?per_page=2")
	assert.True(t, page.Enabled)
	require.Len(t, page.Items, 2)
	assert.Empty(t, page.Items[0].ActorName, "deleted account")
	assert.Equal(t, "user2", page.Items[1].ActorName)
	assert.Equal(t, "user2", page.Items[1].TargetName)

	page = getJSON[auditPageResponse](t, e, admin, "/api/v2/admin/logs/audit?per_page=2&before="+page.Next)
	require.Len(t, page.Items, 1)
	assert.Equal(t, "user1", page.Items[0].ActorName)
	assert.Empty(t, page.Items[0].TargetName, "a task is not a user")
	assert.Empty(t, page.Next)

	page = getJSON[auditPageResponse](t, e, admin, "/api/v2/admin/logs/audit?category=auth&outcome=failure&user_id=2")
	assert.Len(t, page.Items, 1)

	res := adminReq(t, e, http.MethodGet, "/api/v2/admin/logs/audit/download?category=auth", admin, "")
	require.Equal(t, http.StatusOK, res.Code)
	var entry audit.Entry
	require.NoError(t, json.Unmarshal(res.Body.Bytes(), &entry))
	assert.Equal(t, audit.ActionLoginFailed, entry.Action)
}
