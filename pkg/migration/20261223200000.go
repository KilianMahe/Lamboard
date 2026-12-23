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

// Fork migration: import of external iCal calendars (e.g. Google Calendar) into projects.

type forkCalendarSource20261223200000 struct {
	ID           int64     `xorm:"bigint autoincr not null unique pk"`
	UserID       int64     `xorm:"bigint not null INDEX"`
	ProjectID    int64     `xorm:"bigint not null INDEX"`
	Title        string    `xorm:"varchar(250) not null"`
	URL          string    `xorm:"text not null 'url'"`
	Enabled      bool      `xorm:"not null default true"`
	LastSyncedAt time.Time `xorm:"datetime null"`
	LastError    string    `xorm:"text null"`
	LastCreated  int       `xorm:"int not null default 0"`
	LastUpdated  int       `xorm:"int not null default 0"`
	LastRemoved  int       `xorm:"int not null default 0"`
	Created      time.Time `xorm:"created not null"`
	Updated      time.Time `xorm:"updated not null"`
}

func (forkCalendarSource20261223200000) TableName() string { return "fork_calendar_sources" }

type forkCalendarImportedEvent20261223200000 struct {
	ID              int64     `xorm:"bigint autoincr not null unique pk"`
	SourceID        int64     `xorm:"bigint not null unique(fork_cie_source_event)"`
	EventKey        string    `xorm:"varchar(64) not null unique(fork_cie_source_event)"`
	TaskID          int64     `xorm:"bigint not null INDEX"`
	ContentHash     string    `xorm:"varchar(64) not null"`
	OccurrenceStart time.Time `xorm:"datetime not null"`
	OccurrenceEnd   time.Time `xorm:"datetime not null"`
}

func (forkCalendarImportedEvent20261223200000) TableName() string {
	return "fork_calendar_imported_events"
}

func init() {
	migrations = append(migrations, &xormigrate.Migration{
		ID:          "20261223200000",
		Description: "Fork: add calendar import sources",
		Migrate: func(tx *xorm.Engine) error {
			return tx.Sync( //nolint:forbidigo // brand-new tables, nothing to drop
				forkCalendarSource20261223200000{},
				forkCalendarImportedEvent20261223200000{},
			)
		},
		Rollback: func(tx *xorm.Engine) error {
			return nil
		},
	})
}
