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

// Package forkfeatures decides which licensed Vikunja features Lamboard turns on.
//
// Lamboard (the naroner fork) makes time tracking, user invites, the admin
// panel and the audit log available without a license key. The owner of the fork confirmed this
// choice knowing that these features fund Vikunja's development (tickets #33, #34 and #84).
// pkg/license itself is left untouched: every gate goes through this package.
package forkfeatures

import (
	"sort"

	"code.vikunja.io/api/pkg/license"
)

// alwaysOn lists the features Lamboard enables regardless of the license.
var alwaysOn = map[license.Feature]bool{
	license.FeatureTimeTracking: true,
	license.FeatureUserInvites:  true,
	license.FeatureAdminPanel:   true,
	license.FeatureAuditLogs:    true,
}

// disabledForTests lets tests exercise the original license gates.
var disabledForTests bool

// IsEnabled reports whether a feature is available on this instance.
func IsEnabled(feature license.Feature) bool {
	if !disabledForTests && alwaysOn[feature] {
		return true
	}
	return license.IsFeatureEnabled(feature)
}

// EnabledProFeatures returns the licensed features plus the ones Lamboard always enables,
// sorted by their JSON key like license.EnabledProFeatures.
func EnabledProFeatures() []license.Feature {
	seen := map[license.Feature]bool{}
	out := []license.Feature{}
	for _, f := range license.EnabledProFeatures() {
		if !seen[f] {
			seen[f] = true
			out = append(out, f)
		}
	}
	if !disabledForTests {
		for f := range alwaysOn {
			if !seen[f] {
				seen[f] = true
				out = append(out, f)
			}
		}
	}
	sort.Slice(out, func(i, j int) bool {
		return out[i].String() < out[j].String()
	})
	return out
}

// DisableForTests restores the upstream behaviour (license only) until the returned
// function is called. Used by the upstream tests that check the license gates.
func DisableForTests() func() {
	disabledForTests = true
	return func() { disabledForTests = false }
}
