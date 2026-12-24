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

package migration

import (
	"time"

	"src.techknowlogick.com/xormigrate"
	"xorm.io/xorm"
)

// Fork migration: personal display choices per project (calendar tab, overview).

type forkProjectPreferences20261224090000 struct {
	ID               int64     `xorm:"bigint autoincr not null unique pk"`
	UserID           int64     `xorm:"bigint not null unique(fork_pp_user_project)"`
	ProjectID        int64     `xorm:"bigint not null index unique(fork_pp_user_project)"`
	HideCalendar     bool      `xorm:"not null default false"`
	HideFromOverview bool      `xorm:"not null default false"`
	Created          time.Time `xorm:"created not null"`
	Updated          time.Time `xorm:"updated not null"`
}

func (forkProjectPreferences20261224090000) TableName() string { return "fork_project_preferences" }

func init() {
	migrations = append(migrations, &xormigrate.Migration{
		ID:          "20261224090000",
		Description: "Fork: add project display preferences",
		Migrate: func(tx *xorm.Engine) error {
			return tx.Sync(forkProjectPreferences20261224090000{}) //nolint:forbidigo // brand-new table, nothing to drop
		},
		Rollback: func(tx *xorm.Engine) error {
			return nil
		},
	})
}
