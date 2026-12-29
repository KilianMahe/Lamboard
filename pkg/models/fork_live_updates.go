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
	"code.vikunja.io/api/pkg/events"

	"xorm.io/xorm"
)

// ProjectContentChangedEvent covers changes to what a project shows that no task or project event
// describes: its kanban columns and views, and tasks which left it. It only feeds the live updates.
// It is deliberately not offered as a webhook.
type ProjectContentChangedEvent struct {
	ProjectID int64 `json:"project_id"`
	// Zero when the project itself, its columns or its views changed instead of a task.
	TaskID int64 `json:"task_id"`
	// People who just lost access: a permission check after the change can no longer find them.
	FormerUserIDs []int64 `json:"former_user_ids,omitempty"`
}

// Name defines the name for ProjectContentChangedEvent
func (e *ProjectContentChangedEvent) Name() string {
	return "project.content.changed"
}

func dispatchProjectLayoutChanged(s *xorm.Session, projectID int64) {
	// Internal callers may not set the project.
	if projectID == 0 {
		return
	}
	events.DispatchOnCommit(s, &ProjectContentChangedEvent{ProjectID: projectID})
}

func dispatchProjectAccessLost(s *xorm.Session, projectID int64, userIDs ...int64) {
	events.DispatchOnCommit(s, &ProjectContentChangedEvent{
		ProjectID:     projectID,
		FormerUserIDs: userIDs,
	})
}

// People who only see the old project get no task event: those carry the new project.
func dispatchTaskLeftProject(s *xorm.Session, projectID, taskID int64) {
	events.DispatchOnCommit(s, &ProjectContentChangedEvent{
		ProjectID: projectID,
		TaskID:    taskID,
	})
}

// An estimate lives beside the task, so no task event announces it.
func dispatchTaskEstimateChanged(s *xorm.Session, projectID, taskID int64) {
	events.DispatchOnCommit(s, &ProjectContentChangedEvent{
		ProjectID: projectID,
		TaskID:    taskID,
	})
}
