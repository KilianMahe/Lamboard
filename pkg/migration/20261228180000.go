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

// Fork migration: buttons in ntfy notifications.

type forkNtfySettings20261228180000 struct {
	ActionsEnabled bool `xorm:"not null default false"`
}

func (forkNtfySettings20261228180000) TableName() string { return "fork_ntfy_settings" }

type forkNtfyActionToken20261228180000 struct {
	ID        int64     `xorm:"bigint autoincr not null unique pk"`
	TokenHash string    `xorm:"varchar(64) not null unique"`
	UserID    int64     `xorm:"bigint not null index"`
	TaskID    int64     `xorm:"bigint not null"`
	Action    string    `xorm:"varchar(20) not null"`
	Used      bool      `xorm:"not null default false"`
	ExpiresAt time.Time `xorm:"datetime not null index"`
	Created   time.Time `xorm:"created not null"`
}

func (forkNtfyActionToken20261228180000) TableName() string { return "fork_ntfy_action_tokens" }

func init() {
	migrations = append(migrations, &xormigrate.Migration{
		ID:          "20261228180000",
		Description: "Fork: add ntfy notification buttons",
		Migrate: func(tx *xorm.Engine) error {
			if err := partialSync(tx, forkNtfySettings20261228180000{}); err != nil {
				return err
			}
			return tx.Sync(forkNtfyActionToken20261228180000{}) //nolint:forbidigo // brand-new table, nothing to drop
		},
		Rollback: func(tx *xorm.Engine) error {
			return nil
		},
	})
}
