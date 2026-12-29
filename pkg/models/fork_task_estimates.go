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

	"xorm.io/builder"
	"xorm.io/xorm"
)

// Fork: estimated duration of a task (ticket "Durée estimée et charge de la journée"). It lives in
// its own table and routes because the task model is shared with the frozen /api/v1.

// MaxTaskEstimateMinutes keeps typing mistakes out: 1000 hours.
const MaxTaskEstimateMinutes = 60000

// A task just marked as done keeps its estimate in the list, so the day it was done on adds up.
const taskEstimateDoneWindow = 7 * 24 * time.Hour

// TaskEstimate is how long a task should take. A task without a row has no estimate. It belongs to
// the task, not to a user: everyone who sees the task sees the same value.
type TaskEstimate struct {
	ID      int64     `xorm:"bigint autoincr not null unique pk" json:"-"`
	TaskID  int64     `xorm:"bigint not null unique" json:"task_id" readOnly:"true" doc:"The task this estimate belongs to."`
	Minutes int64     `xorm:"bigint not null" json:"minutes" minimum:"0" maximum:"60000" doc:"How long the task should take, in minutes. 0 means no estimate."`
	Created time.Time `xorm:"created not null" json:"-"`
	Updated time.Time `xorm:"updated not null" json:"-"`
}

// TableName holds the table name
func (*TaskEstimate) TableName() string {
	return "fork_task_estimates"
}

// ListTaskEstimates returns the estimates of the tasks the user can read which are open or were done
// in the last days.
func ListTaskEstimates(s *xorm.Session, a web.Auth) ([]*TaskEstimate, error) {
	accessible, err := accessibleProjectIDsCond(s, a, "project_id")
	if err != nil {
		return nil, err
	}
	estimates := []*TaskEstimate{}
	err = s.
		In("task_id", builder.
			Select("id").
			From("tasks").
			Where(builder.And(
				accessible,
				builder.IsNull{"deleted_at"},
				builder.Or(
					builder.Eq{"done": false},
					builder.Gte{"done_at": time.Now().Add(-taskEstimateDoneWindow).UTC()},
				),
			))).
		OrderBy("task_id ASC").
		Find(&estimates)
	return estimates, err
}

// GetTaskEstimate returns the estimate of a task the user can read.
func GetTaskEstimate(s *xorm.Session, a web.Auth, taskID int64) (*TaskEstimate, error) {
	task := &Task{ID: taskID}
	can, _, err := task.CanRead(s, a)
	if err != nil {
		return nil, err
	}
	if !can {
		return nil, ErrGenericForbidden{}
	}
	estimate := &TaskEstimate{}
	if _, err := s.Where("task_id = ?", taskID).Get(estimate); err != nil {
		return nil, err
	}
	estimate.TaskID = taskID
	return estimate, nil
}

// SaveTaskEstimate stores the estimate of a task the user can change. 0 removes it.
func SaveTaskEstimate(s *xorm.Session, a web.Auth, taskID, minutes int64) (*TaskEstimate, error) {
	task := &Task{ID: taskID}
	can, err := task.CanUpdate(s, a)
	if err != nil {
		return nil, err
	}
	if !can {
		return nil, ErrGenericForbidden{}
	}
	if minutes < 0 || minutes > MaxTaskEstimateMinutes {
		return nil, InvalidFieldError([]string{"minutes"})
	}
	stored, err := GetTaskByIDSimple(s, taskID)
	if err != nil {
		return nil, err
	}

	existing := &TaskEstimate{}
	has, err := s.Where("task_id = ?", taskID).Get(existing)
	if err != nil {
		return nil, err
	}
	estimate := &TaskEstimate{
		TaskID:  taskID,
		Minutes: minutes,
	}
	switch {
	case existing.Minutes == minutes:
		return estimate, nil
	case minutes == 0:
		_, err = s.ID(existing.ID).Delete(&TaskEstimate{})
	case has:
		_, err = s.ID(existing.ID).Cols("minutes").Update(estimate)
	default:
		_, err = s.Insert(estimate)
	}
	if err != nil {
		return nil, err
	}
	dispatchTaskEstimateChanged(s, stored.ProjectID, taskID)
	return estimate, nil
}

func deleteTaskEstimate(s *xorm.Session, taskID int64) error {
	_, err := s.Where("task_id = ?", taskID).Delete(&TaskEstimate{})
	return err
}

// copyTaskEstimates gives duplicated tasks the estimates of the originals (old task id to new).
func copyTaskEstimates(s *xorm.Session, newTaskIDs map[int64]int64) error {
	oldTaskIDs := make([]int64, 0, len(newTaskIDs))
	for id := range newTaskIDs {
		oldTaskIDs = append(oldTaskIDs, id)
	}
	estimates := []*TaskEstimate{}
	if err := s.In("task_id", oldTaskIDs).Find(&estimates); err != nil {
		return err
	}
	for _, estimate := range estimates {
		if _, err := s.Insert(&TaskEstimate{
			TaskID:  newTaskIDs[estimate.TaskID],
			Minutes: estimate.Minutes,
		}); err != nil {
			return err
		}
	}
	return nil
}
