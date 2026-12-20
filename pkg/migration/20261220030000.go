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

// Fork migration: ntfy settings and per-project notification routing.

type forkNtfySettings20261220030000 struct {
	ID              int64     `xorm:"bigint autoincr not null unique pk"`
	UserID          int64     `xorm:"bigint not null unique"`
	Enabled         bool      `xorm:"not null default false"`
	ServerURL       string    `xorm:"varchar(500) not null"`
	Topic           string    `xorm:"varchar(250) not null"`
	Token           string    `xorm:"varchar(500) null"`
	DefaultPriority int       `xorm:"int not null default 3"`
	Created         time.Time `xorm:"created not null"`
	Updated         time.Time `xorm:"updated not null"`
}

func (forkNtfySettings20261220030000) TableName() string { return "fork_ntfy_settings" }

type forkProjectNotificationRule20261220030000 struct {
	ID        int64     `xorm:"bigint autoincr not null unique pk"`
	UserID    int64     `xorm:"bigint not null index"`
	ProjectID int64     `xorm:"bigint not null index"`
	Event     string    `xorm:"varchar(100) not null"`
	Channel   string    `xorm:"varchar(20) not null"`
	WebhookID int64     `xorm:"bigint not null default 0"`
	Created   time.Time `xorm:"created not null"`
}

func (forkProjectNotificationRule20261220030000) TableName() string {
	return "fork_project_notification_rules"
}

type forkProjectNotificationSettings20261220030000 struct {
	ID              int64     `xorm:"bigint autoincr not null unique pk"`
	UserID          int64     `xorm:"bigint not null unique(fork_pns_user_project)"`
	ProjectID       int64     `xorm:"bigint not null index unique(fork_pns_user_project)"`
	NtfyTopic       string    `xorm:"varchar(250) null"`
	IncludeChildren bool      `xorm:"not null default false"`
	Created         time.Time `xorm:"created not null"`
	Updated         time.Time `xorm:"updated not null"`
}

func (forkProjectNotificationSettings20261220030000) TableName() string {
	return "fork_project_notification_settings"
}

func init() {
	migrations = append(migrations, &xormigrate.Migration{
		ID:          "20261220030000",
		Description: "Fork: add ntfy settings and project notification rules",
		Migrate: func(tx *xorm.Engine) error {
			return tx.Sync( //nolint:forbidigo // brand-new tables, nothing to drop
				forkNtfySettings20261220030000{},
				forkProjectNotificationRule20261220030000{},
				forkProjectNotificationSettings20261220030000{},
			)
		},
		Rollback: func(tx *xorm.Engine) error {
			return tx.DropTables(
				forkProjectNotificationSettings20261220030000{},
				forkProjectNotificationRule20261220030000{},
				forkNtfySettings20261220030000{},
			)
		},
	})
}
