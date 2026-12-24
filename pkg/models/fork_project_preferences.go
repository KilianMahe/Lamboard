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

package models

import (
	"time"

	"code.vikunja.io/api/pkg/web"

	"xorm.io/xorm"
)

// Fork: personal display choices for a project (feedback on ticket #47). They only change what
// the user sees: whether the project's calendar tab is shown, and whether the project's tasks
// appear on the overview (home page).

// ProjectPreferences holds one user's display choices for one project. A project without a row
// uses the defaults: calendar shown, project on the overview.
type ProjectPreferences struct {
	ID               int64     `xorm:"bigint autoincr not null unique pk" json:"-"`
	UserID           int64     `xorm:"bigint not null unique(fork_pp_user_project)" json:"-"`
	ProjectID        int64     `xorm:"bigint not null index unique(fork_pp_user_project)" json:"project_id" readOnly:"true" doc:"The project these choices apply to."`
	HideCalendar     bool      `xorm:"not null default false" json:"hide_calendar" doc:"Hide the calendar tab of the project."`
	HideFromOverview bool      `xorm:"not null default false" json:"hide_from_overview" doc:"Leave the project, its sub-projects and their tasks out of the overview (home page)."`
	Created          time.Time `xorm:"created not null" json:"-"`
	Updated          time.Time `xorm:"updated not null" json:"-"`
}

// TableName holds the table name
func (*ProjectPreferences) TableName() string {
	return "fork_project_preferences"
}

// ListProjectPreferences returns every project for which the user changed a default.
func ListProjectPreferences(s *xorm.Session, userID int64) ([]*ProjectPreferences, error) {
	prefs := []*ProjectPreferences{}
	err := s.Where("user_id = ?", userID).OrderBy("project_id ASC").Find(&prefs)
	return prefs, err
}

// SaveProjectPreferences stores the user's choices for a project they can read. Choices equal to
// the defaults remove the row.
func SaveProjectPreferences(s *xorm.Session, a web.Auth, projectID int64, in *ProjectPreferences) (*ProjectPreferences, error) {
	if err := canReadProjectForRules(s, a, projectID); err != nil {
		return nil, err
	}
	out := &ProjectPreferences{
		UserID:           a.GetID(),
		ProjectID:        projectID,
		HideCalendar:     in.HideCalendar,
		HideFromOverview: in.HideFromOverview,
	}

	existing := &ProjectPreferences{}
	has, err := s.Where("user_id = ? AND project_id = ?", a.GetID(), projectID).Get(existing)
	if err != nil {
		return nil, err
	}
	switch {
	case !out.HideCalendar && !out.HideFromOverview:
		if has {
			_, err = s.ID(existing.ID).Delete(&ProjectPreferences{})
		}
	case has:
		out.ID = existing.ID
		_, err = s.ID(existing.ID).Cols("hide_calendar", "hide_from_overview").Update(out)
	default:
		_, err = s.Insert(out)
	}
	return out, err
}

// deleteProjectPreferencesOfUser is part of the account deletion.
func deleteProjectPreferencesOfUser(s *xorm.Session, userID int64) error {
	_, err := s.Where("user_id = ?", userID).Delete(&ProjectPreferences{})
	return err
}
