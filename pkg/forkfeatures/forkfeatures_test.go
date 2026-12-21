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
package forkfeatures

import (
	"testing"

	"code.vikunja.io/api/pkg/license"

	"github.com/stretchr/testify/assert"
)

func TestIsEnabledWithoutLicense(t *testing.T) {
	license.ResetForTests()

	assert.True(t, IsEnabled(license.FeatureTimeTracking))
	assert.True(t, IsEnabled(license.FeatureUserInvites))
	assert.True(t, IsEnabled(license.FeatureAdminPanel))
	assert.False(t, IsEnabled(license.FeatureAuditLogs), "audit logs stay licensed")
}

func TestEnabledProFeaturesWithoutLicense(t *testing.T) {
	license.ResetForTests()

	names := []string{}
	for _, f := range EnabledProFeatures() {
		names = append(names, f.String())
	}
	assert.Equal(t, []string{"admin_panel", "time_tracking", "user_invites"}, names)
}

func TestDisableForTests(t *testing.T) {
	license.ResetForTests()
	restore := DisableForTests()
	assert.False(t, IsEnabled(license.FeatureTimeTracking))
	assert.Empty(t, EnabledProFeatures())
	restore()
	assert.True(t, IsEnabled(license.FeatureTimeTracking))
}
