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

package websocket

import (
	"encoding/json"
	"maps"
	"slices"
	"sync"
	"time"

	"code.vikunja.io/api/pkg/db"
	"code.vikunja.io/api/pkg/events"
	"code.vikunja.io/api/pkg/log"
	"code.vikunja.io/api/pkg/models"
	"code.vikunja.io/api/pkg/user"

	"github.com/ThreeDotsLabs/watermill/message"
	"xorm.io/xorm"
)

const projectChangedEvent = "project.changed"

// A bulk update fires one event per task: collect them so clients refetch once and the send buffer never fills up.
const projectChangeWindow = 200 * time.Millisecond

var newFlushSession = db.NewReadSession

// ProjectChange tells clients what to refetch. It carries ids only, so the API stays the one place
// deciding what a user may see of a task.
type ProjectChange struct {
	ProjectID int64   `json:"project_id"`
	TaskIDs   []int64 `json:"task_ids"`
	// Layout is set when the project itself, its columns or its views changed.
	Layout bool `json:"layout"`
}

type pendingProjectChange struct {
	taskIDs map[int64]struct{}
	layout  bool
	// Announced to these users even though they can't read the project anymore.
	formerUserIDs map[int64]struct{}
}

type projectChangeCollector struct {
	mu      sync.Mutex
	window  time.Duration
	pending map[int64]*pendingProjectChange
}

func newProjectChangeCollector(window time.Duration) *projectChangeCollector {
	return &projectChangeCollector{
		window:  window,
		pending: make(map[int64]*pendingProjectChange),
	}
}

// The window starts with the first change and is not extended, so a steady stream still gets through.
func (c *projectChangeCollector) add(projectID, taskID int64, formerUserIDs ...int64) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if len(c.pending) == 0 {
		time.AfterFunc(c.window, c.flush)
	}
	change, has := c.pending[projectID]
	if !has {
		change = &pendingProjectChange{
			taskIDs:       make(map[int64]struct{}),
			formerUserIDs: make(map[int64]struct{}),
		}
		c.pending[projectID] = change
	}
	for _, userID := range formerUserIDs {
		change.formerUserIDs[userID] = struct{}{}
	}
	if taskID == 0 {
		change.layout = true
		return
	}
	change.taskIDs[taskID] = struct{}{}
}

func (c *projectChangeCollector) flush() {
	c.mu.Lock()
	pending := c.pending
	c.pending = make(map[int64]*pendingProjectChange)
	c.mu.Unlock()

	hub := GetHub()
	if hub == nil {
		return
	}
	userIDs := hub.subscribedUserIDs(projectChangedEvent)
	if len(userIDs) == 0 {
		return
	}

	// Runs on a timer goroutine, where a panic would take the whole server down.
	defer func() {
		if r := recover(); r != nil {
			log.Errorf("WebSocket: could not announce project changes: %v", r)
		}
	}()

	// Opening a transaction panics while the database is unreachable, and these reads need none.
	s := newFlushSession()
	defer s.Close()

	for projectID, change := range pending {
		data := &ProjectChange{
			ProjectID: projectID,
			TaskIDs:   slices.AppendSeq([]int64{}, maps.Keys(change.taskIDs)),
			Layout:    change.layout,
		}
		for _, userID := range userIDs {
			_, isFormer := change.formerUserIDs[userID]
			if isFormer || canReadProject(s, projectID, userID) {
				hub.PublishForUser(userID, projectChangedEvent, data)
			}
		}
	}
}

func canReadProject(s *xorm.Session, projectID, userID int64) bool {
	canRead, _, err := (&models.Project{ID: projectID}).CanRead(s, &user.User{ID: userID})
	// Returned only to people who could read the project before it was trashed, so its deletion concerns them.
	if models.IsErrProjectIsInTrash(err) {
		return true
	}
	// Expected for a project which was purged in the meantime.
	if models.IsErrProjectDoesNotExist(err) {
		log.Debugf("WebSocket: not announcing changes of project %d to user %d: %v", projectID, userID, err)
		return false
	}
	if err != nil {
		log.Warningf("WebSocket: could not check whether user %d may see changes of project %d: %v", userID, projectID, err)
		return false
	}
	return canRead
}

// ProjectChangeListener announces changes to a project's tasks and columns to everyone viewing it.
type ProjectChangeListener struct {
	collector *projectChangeCollector
}

// Name returns the listener name.
func (l *ProjectChangeListener) Name() string { return "websocket.project.changed" }

// Handle processes any task or project event and ProjectContentChangedEvent.
func (l *ProjectChangeListener) Handle(msg *message.Message) error {
	var event struct {
		ProjectID     int64   `json:"project_id"`
		TaskID        int64   `json:"task_id"`
		FormerUserIDs []int64 `json:"former_user_ids"`
		Project       *struct {
			ID int64 `json:"id"`
		} `json:"project"`
		Task *struct {
			ID        int64 `json:"id"`
			ProjectID int64 `json:"project_id"`
		} `json:"task"`
		Relation *struct {
			OtherTaskID int64 `json:"other_task_id"`
		} `json:"relation"`
	}
	if err := json.Unmarshal(msg.Payload, &event); err != nil {
		return err
	}

	if event.ProjectID != 0 {
		l.collector.add(event.ProjectID, event.TaskID, event.FormerUserIDs...)
	}
	if event.Project != nil && event.Project.ID != 0 {
		l.collector.add(event.Project.ID, 0)
	}
	if event.Task != nil && event.Task.ProjectID != 0 && event.Task.ID != 0 {
		l.collector.add(event.Task.ProjectID, event.Task.ID)
	}
	if event.Relation != nil && event.Relation.OtherTaskID != 0 {
		return l.addTask(event.Relation.OtherTaskID)
	}
	return nil
}

// The other side of a relation shows it too, possibly in another project.
func (l *ProjectChangeListener) addTask(taskID int64) error {
	s := db.NewSession()
	defer s.Close()

	task, err := models.GetTaskByIDSimple(s, taskID)
	if models.IsErrTaskDoesNotExist(err) {
		return nil
	}
	if err != nil {
		return err
	}
	l.collector.add(task.ProjectID, task.ID)
	return nil
}

func registerProjectChangeListener() {
	listener := &ProjectChangeListener{collector: newProjectChangeCollector(projectChangeWindow)}
	for _, event := range []events.Event{
		&models.TaskCreatedEvent{},
		&models.TaskUpdatedEvent{},
		&models.TaskDeletedEvent{},
		&models.TaskRestoredEvent{},
		&models.TaskPurgedEvent{},
		&models.TaskAssigneeCreatedEvent{},
		&models.TaskAssigneeDeletedEvent{},
		&models.TaskCommentCreatedEvent{},
		&models.TaskCommentUpdatedEvent{},
		&models.TaskCommentDeletedEvent{},
		&models.TaskAttachmentCreatedEvent{},
		&models.TaskAttachmentDeletedEvent{},
		&models.TaskReferenceCreatedEvent{},
		&models.TaskReferenceUpdatedEvent{},
		&models.TaskReferenceDeletedEvent{},
		&models.TaskRelationCreatedEvent{},
		&models.TaskRelationDeletedEvent{},
		&models.ProjectCreatedEvent{},
		&models.ProjectUpdatedEvent{},
		&models.ProjectDeletedEvent{},
		&models.ProjectRestoredEvent{},
		&models.ProjectSharedWithUserEvent{},
		&models.ProjectSharedWithTeamEvent{},
		&models.ProjectContentChangedEvent{},
	} {
		events.RegisterListener(event.Name(), listener)
	}
}
