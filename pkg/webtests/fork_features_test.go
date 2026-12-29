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

	"code.vikunja.io/api/pkg/db"
	"code.vikunja.io/api/pkg/license"
	"code.vikunja.io/api/pkg/user"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Lamboard enables time tracking, user invites and the admin panel without a license.
func TestForkFeatures_WithoutLicense(t *testing.T) {
	t.Run("admin panel answers for an instance admin", func(t *testing.T) {
		e, err := setupTestEnv()
		require.NoError(t, err)
		license.ResetForTests()

		admin := promoteToAdmin(t, 1)
		res := adminReq(t, e, http.MethodGet, "/api/v1/admin/overview", admin, "")
		assert.Equal(t, http.StatusOK, res.Code)
		res = adminReq(t, e, http.MethodGet, "/api/v2/admin/overview", admin, "")
		assert.Equal(t, http.StatusOK, res.Code)
	})

	t.Run("admin panel stays closed to normal users", func(t *testing.T) {
		e, err := setupTestEnv()
		require.NoError(t, err)
		license.ResetForTests()

		s := db.NewSession()
		defer s.Close()
		u, err := user.GetUserByID(s, 1)
		require.NoError(t, err)
		res := adminReq(t, e, http.MethodGet, "/api/v1/admin/overview", u, "")
		assert.Equal(t, http.StatusNotFound, res.Code)
	})

	t.Run("time entries are available", func(t *testing.T) {
		e, err := setupTestEnv()
		require.NoError(t, err)
		license.ResetForTests()

		rec := humaRequest(t, e, http.MethodGet, "/api/v2/time-entries", "", humaTokenFor(t, &testuser1), "")
		assert.Equal(t, http.StatusOK, rec.Code)
	})

	t.Run("info lists the enabled features", func(t *testing.T) {
		e, err := setupTestEnv()
		require.NoError(t, err)
		license.ResetForTests()

		rec := humaRequest(t, e, http.MethodGet, "/api/v1/info", "", "", "")
		require.Equal(t, http.StatusOK, rec.Code)
		assert.Contains(t, rec.Body.String(), `"enabled_pro_features":["admin_panel","audit_logs","time_tracking","user_invites"]`)
	})
}
