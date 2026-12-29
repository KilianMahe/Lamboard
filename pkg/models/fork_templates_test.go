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
	"testing"
	"time"

	"code.vikunja.io/api/pkg/db"
	"code.vikunja.io/api/pkg/user"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"xorm.io/xorm"
)

func templateTestUser(t *testing.T, s *xorm.Session, timezone string) *user.User {
	t.Helper()
	_, err := s.ID(1).Cols("timezone").Update(&user.User{Timezone: timezone})
	require.NoError(t, err)
	u, err := user.GetUserByID(s, 1)
	require.NoError(t, err)
	return u
}

func createTemplateTestTask(t *testing.T, s *xorm.Session, u *user.User, task *Task) *Task {
	t.Helper()
	require.NoError(t, task.Create(s, u))
	return task
}

func relateTemplateTestTasks(t *testing.T, s *xorm.Session, u *user.User, task, other *Task, kind RelationKind) {
	t.Helper()
	require.NoError(t, (&TaskRelation{
		TaskID:       task.ID,
		OtherTaskID:  other.ID,
		RelationKind: kind,
	}).Create(s, u))
}

func tasksByTitle(t *testing.T, s *xorm.Session, projectID int64) map[string]*Task {
	t.Helper()
	tasks := []*Task{}
	require.NoError(t, s.Where("project_id = ?", projectID).Find(&tasks))
	byTitle := make(map[string]*Task, len(tasks))
	for _, task := range tasks {
		byTitle[task.Title] = task
	}
	return byTitle
}

func TestTemplateOfProject(t *testing.T) {
	db.LoadAndAssertFixtures(t)
	s := db.NewSession()
	defer s.Close()
	u := templateTestUser(t, s, "Europe/Paris")
	paris, err := time.LoadLocation("Europe/Paris")
	require.NoError(t, err)

	source := &Project{
		Title:       "Release",
		Description: `<p>Steps</p><img src="/api/v1/tasks/1/attachments/2">`,
		HexColor:    "ff0000",
	}
	require.NoError(t, source.Create(s, u))
	views, err := getViewsForProject(s, source.ID)
	require.NoError(t, err)
	var kanban *ProjectView
	for _, view := range views {
		if view.ViewKind == ProjectViewKindKanban {
			kanban = view
		}
	}
	require.NotNil(t, kanban)
	review := &Bucket{
		Title:         "Review",
		Limit:         3,
		Position:      150,
		ProjectID:     source.ID,
		ProjectViewID: kanban.ID,
	}
	require.NoError(t, review.Create(s, u))

	// The clocks go forward on 2026-03-29 in Paris: 18:00 must stay 18:00.
	write := createTemplateTestTask(t, s, u, &Task{
		Title:       "Write",
		ProjectID:   source.ID,
		Priority:    3,
		RepeatAfter: 86400,
		DueDate:     time.Date(2026, 3, 27, 18, 0, 0, 0, paris),
		Reminders: []*TaskReminder{
			{RelativeTo: ReminderRelationDueDate, RelativePeriod: -3600},
			{Reminder: time.Date(2026, 3, 26, 9, 0, 0, 0, paris)},
		},
	})
	proofread := createTemplateTestTask(t, s, u, &Task{
		Title:     "Proofread",
		ProjectID: source.ID,
		DueDate:   time.Date(2026, 3, 30, 18, 0, 0, 0, paris),
		BucketID:  review.ID,
	})
	publish := createTemplateTestTask(t, s, u, &Task{
		Title:     "Publish",
		ProjectID: source.ID,
		Done:      true,
	})
	relateTemplateTestTasks(t, s, u, write, proofread, RelationKindSubtask)
	relateTemplateTestTasks(t, s, u, write, publish, RelationKindBlocking)
	_, err = s.Insert(&LabelTask{TaskID: write.ID, LabelID: 1}, &LabelTask{TaskID: write.ID, LabelID: 3})
	require.NoError(t, err)
	_, err = SaveTaskEstimate(s, u, write.ID, 90)
	require.NoError(t, err)

	// Without a stored position, the bucket still counts.
	_, err = s.Where("task_id = ? AND project_view_id = ?", proofread.ID, kanban.ID).Delete(&TaskPosition{})
	require.NoError(t, err)

	template, err := CreateTemplate(s, u, &TemplateSource{
		Kind:     TemplateKindProject,
		SourceID: source.ID,
	})
	require.NoError(t, err)
	assert.Equal(t, "Release", template.Title)
	assert.Equal(t, "<p>Steps</p>", template.Description)
	assert.Equal(t, int64(3), template.TaskCount)
	assert.Equal(t, int64(90), template.EstimateMinutes)
	assert.True(t, template.HasDates)

	// The template lives on without its source.
	_, err = s.In("id", []int64{write.ID, proofread.ID, publish.ID}).Delete(&Task{})
	require.NoError(t, err)

	template, err = GetTemplate(s, u, template.ID)
	require.NoError(t, err)
	require.Len(t, template.Tasks, 3)
	assert.Len(t, template.Views, len(views))

	parent := int64(1)
	result, err := UseTemplate(s, u, template.ID, &TemplateUse{
		Title:     "Release 2",
		ProjectID: parent,
		StartDate: "2026-06-01",
	})
	require.NoError(t, err)
	assert.Zero(t, result.TaskID)

	created, err := GetProjectSimpleByID(s, result.ProjectID)
	require.NoError(t, err)
	assert.Equal(t, "Release 2", created.Title)
	assert.Equal(t, "ff0000", created.HexColor)
	assert.Equal(t, u.ID, created.OwnerID)
	assert.Equal(t, parent, created.parentID())

	tasks := tasksByTitle(t, s, result.ProjectID)
	require.Len(t, tasks, 3)
	assert.Equal(t, int64(3), tasks["Write"].Priority)
	assert.Equal(t, int64(86400), tasks["Write"].RepeatAfter)
	assert.False(t, tasks["Publish"].Done)
	assert.True(t, tasks["Publish"].DueDate.IsZero())
	assert.True(t, time.Date(2026, 6, 1, 18, 0, 0, 0, paris).Equal(tasks["Write"].DueDate), tasks["Write"].DueDate)
	assert.True(t, time.Date(2026, 6, 4, 18, 0, 0, 0, paris).Equal(tasks["Proofread"].DueDate), tasks["Proofread"].DueDate)

	reminders := []*TaskReminder{}
	require.NoError(t, s.Where("task_id = ?", tasks["Write"].ID).OrderBy("reminder").Find(&reminders))
	require.Len(t, reminders, 2)
	assert.True(t, time.Date(2026, 5, 31, 9, 0, 0, 0, paris).Equal(reminders[0].Reminder), reminders[0].Reminder)
	assert.Equal(t, ReminderRelationDueDate, reminders[1].RelativeTo)
	assert.True(t, time.Date(2026, 6, 1, 17, 0, 0, 0, paris).Equal(reminders[1].Reminder), reminders[1].Reminder)

	// Label 3 belongs to someone else and was only visible through the source.
	labels := []*LabelTask{}
	require.NoError(t, s.Where("task_id = ?", tasks["Write"].ID).Find(&labels))
	require.Len(t, labels, 1)
	assert.Equal(t, int64(1), labels[0].LabelID)

	estimate, err := GetTaskEstimate(s, u, tasks["Write"].ID)
	require.NoError(t, err)
	assert.Equal(t, int64(90), estimate.Minutes)

	for other, kind := range map[string]RelationKind{
		"Proofread": RelationKindSubtask,
		"Publish":   RelationKindBlocking,
	} {
		exists, err := s.
			Where("task_id = ? AND other_task_id = ? AND relation_kind = ?", tasks["Write"].ID, tasks[other].ID, kind).
			Exist(&TaskRelation{})
		require.NoError(t, err)
		assert.True(t, exists, other)
	}

	createdViews, err := getViewsForProject(s, result.ProjectID)
	require.NoError(t, err)
	require.Len(t, createdViews, len(views))
	for _, view := range createdViews {
		count, err := s.Where("project_view_id = ?", view.ID).Count(&TaskPosition{})
		require.NoError(t, err)
		assert.Equal(t, int64(3), count, view.Title)
		if view.ViewKind != ProjectViewKindKanban {
			continue
		}
		buckets := []*Bucket{}
		require.NoError(t, s.Where("project_view_id = ?", view.ID).Find(&buckets))
		titles := make(map[int64]string, len(buckets))
		for _, bucket := range buckets {
			titles[bucket.ID] = bucket.Title
		}
		assert.NotZero(t, view.DefaultBucketID)
		assert.NotZero(t, view.DoneBucketID)
		taskBuckets := []*TaskBucket{}
		require.NoError(t, s.Where("project_view_id = ?", view.ID).Find(&taskBuckets))
		require.Len(t, taskBuckets, 3)
		for _, taskBucket := range taskBuckets {
			switch taskBucket.TaskID {
			case tasks["Proofread"].ID:
				assert.Equal(t, "Review", titles[taskBucket.BucketID])
			default:
				// "Publish" was done and starts over.
				assert.Equal(t, view.DefaultBucketID, taskBucket.BucketID)
			}
		}
	}
}

func TestTemplateOfTask(t *testing.T) {
	db.LoadAndAssertFixtures(t)
	s := db.NewSession()
	defer s.Close()
	u := templateTestUser(t, s, "Europe/Paris")

	outer := createTemplateTestTask(t, s, u, &Task{Title: "Outer", ProjectID: 1})
	trip := createTemplateTestTask(t, s, u, &Task{Title: "Trip", ProjectID: 1})
	pack := createTemplateTestTask(t, s, u, &Task{Title: "Pack", ProjectID: 1})
	socks := createTemplateTestTask(t, s, u, &Task{Title: "Socks", ProjectID: 1, Done: true})
	relateTemplateTestTasks(t, s, u, outer, trip, RelationKindSubtask)
	relateTemplateTestTasks(t, s, u, trip, pack, RelationKindSubtask)
	relateTemplateTestTasks(t, s, u, pack, socks, RelationKindSubtask)

	template, err := CreateTemplate(s, u, &TemplateSource{
		Kind:     TemplateKindTask,
		SourceID: trip.ID,
		Title:    "Packing list",
	})
	require.NoError(t, err)
	require.Len(t, template.Tasks, 3)
	assert.False(t, template.HasDates)
	assert.Zero(t, template.Tasks[0].Parent)

	template.Tasks = append(template.Tasks, &TemplateTask{ID: 9, Parent: 1, Title: "Tickets"})
	template, err = UpdateTemplate(s, u, template.ID, template)
	require.NoError(t, err)
	assert.Equal(t, int64(4), template.TaskCount)

	result, err := UseTemplate(s, u, template.ID, &TemplateUse{Title: "Rome", ProjectID: 1})
	require.NoError(t, err)
	assert.Equal(t, int64(1), result.ProjectID)
	created := &Task{ID: result.TaskID}
	require.NoError(t, created.ReadOne(s, u))
	assert.Equal(t, "Rome", created.Title)
	require.Len(t, created.RelatedTasks[RelationKindSubtask], 2)
	assert.Empty(t, created.RelatedTasks[RelationKindParenttask])

	tasks := []*Task{}
	require.NoError(t, s.Where("title = ? AND id != ?", "Socks", socks.ID).Find(&tasks))
	require.Len(t, tasks, 1)
	assert.False(t, tasks[0].Done)

	t.Run("replace", func(t *testing.T) {
		replaced, err := ReplaceTemplate(s, u, template.ID, &TemplateSource{Kind: TemplateKindTask, SourceID: pack.ID})
		require.NoError(t, err)
		assert.Equal(t, template.ID, replaced.ID)
		assert.Equal(t, "Packing list", replaced.Title)
		assert.Equal(t, int64(2), replaced.TaskCount)

		_, err = ReplaceTemplate(s, u, template.ID, &TemplateSource{Kind: TemplateKindProject, SourceID: 1})
		require.Error(t, err)
	})
}

func TestTemplatePermissions(t *testing.T) {
	db.LoadAndAssertFixtures(t)
	s := db.NewSession()
	defer s.Close()
	u := &user.User{ID: 1}
	stranger := &user.User{ID: 13}

	template, err := CreateTemplate(s, u, &TemplateSource{Kind: TemplateKindTask, SourceID: 1})
	require.NoError(t, err)

	t.Run("other users do not find it", func(t *testing.T) {
		list, err := ListTemplates(s, stranger)
		require.NoError(t, err)
		assert.Empty(t, list)
		_, err = GetTemplate(s, stranger, template.ID)
		require.ErrorIs(t, err, ErrTemplateDoesNotExist{TemplateID: template.ID})
		_, err = UseTemplate(s, stranger, template.ID, &TemplateUse{ProjectID: 1})
		require.ErrorIs(t, err, ErrTemplateDoesNotExist{TemplateID: template.ID})
		require.ErrorIs(t, DeleteTemplate(s, stranger, template.ID), ErrTemplateDoesNotExist{TemplateID: template.ID})
	})
	t.Run("the source must be readable", func(t *testing.T) {
		_, err := CreateTemplate(s, stranger, &TemplateSource{Kind: TemplateKindTask, SourceID: 1})
		require.ErrorIs(t, err, ErrGenericForbidden{})
		_, err = CreateTemplate(s, stranger, &TemplateSource{Kind: TemplateKindProject, SourceID: 1})
		require.ErrorIs(t, err, ErrGenericForbidden{})
		_, err = CreateTemplate(s, u, &TemplateSource{Kind: TemplateKindProject, SourceID: -2})
		require.Error(t, err)
	})
	t.Run("the target must be writable", func(t *testing.T) {
		// User 1 can only read project 9.
		_, err := UseTemplate(s, u, template.ID, &TemplateUse{ProjectID: 9})
		require.ErrorIs(t, err, ErrGenericForbidden{})
		project, err := CreateTemplate(s, u, &TemplateSource{Kind: TemplateKindProject, SourceID: 1})
		require.NoError(t, err)
		_, err = UseTemplate(s, u, project.ID, &TemplateUse{ProjectID: 9})
		require.ErrorIs(t, err, ErrGenericForbidden{})
	})
	t.Run("link shares have none", func(t *testing.T) {
		share := &LinkSharing{ID: 1, ProjectID: 1, Permission: PermissionAdmin}
		_, err := ListTemplates(s, share)
		require.Error(t, err)
		_, err = CreateTemplate(s, share, &TemplateSource{Kind: TemplateKindTask, SourceID: 1})
		require.Error(t, err)
	})
	t.Run("deleted with the account", func(t *testing.T) {
		require.NoError(t, deleteTemplatesOfUser(s, u.ID))
		list, err := ListTemplates(s, u)
		require.NoError(t, err)
		assert.Empty(t, list)
	})
}

func TestTemplateValidation(t *testing.T) {
	task := func(id, parent int64) *TemplateTask {
		return &TemplateTask{ID: id, Parent: parent, Title: "Task"}
	}
	dated := task(1, 0)
	dated.DueDate = &TemplateDate{Day: 2, Time: "25:00"}
	unknownReminder := task(1, 0)
	unknownReminder.Reminders = []*TemplateReminder{{RelativeTo: "created"}}
	related := task(1, 0)
	related.Relations = []*TemplateRelation{{Kind: RelationKindRelated, Task: 7}}

	for name, template := range map[string]*Template{
		"no title":         {Title: " ", Tasks: []*TemplateTask{task(1, 0)}},
		"same id twice":    {Title: "T", Tasks: []*TemplateTask{task(1, 0), task(1, 0)}},
		"own parent":       {Title: "T", Tasks: []*TemplateTask{task(1, 1)}},
		"parent after":     {Title: "T", Tasks: []*TemplateTask{task(1, 2), task(2, 0)}},
		"two roots":        {Title: "T", Kind: TemplateKindTask, Tasks: []*TemplateTask{task(1, 0), task(2, 0)}},
		"no task":          {Title: "T", Kind: TemplateKindTask},
		"empty task title": {Title: "T", Tasks: []*TemplateTask{{ID: 1}}},
		"no such time":     {Title: "T", Tasks: []*TemplateTask{dated}},
		"unknown reminder": {Title: "T", Tasks: []*TemplateTask{unknownReminder}},
		"relation to none": {Title: "T", Tasks: []*TemplateTask{related}},
	} {
		t.Run(name, func(t *testing.T) {
			require.Error(t, template.finish())
		})
	}
	colored := &Template{Title: "T", HexColor: "red and blue"}
	require.NoError(t, colored.finish())
	assert.Empty(t, colored.HexColor)
	require.NoError(t, (&Template{Title: "Empty project", Kind: TemplateKindProject}).finish())
}
