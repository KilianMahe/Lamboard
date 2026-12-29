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
	"cmp"
	"fmt"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"code.vikunja.io/api/pkg/config"
	"code.vikunja.io/api/pkg/user"
	"code.vikunja.io/api/pkg/utils"
	"code.vikunja.io/api/pkg/web"

	"xorm.io/builder"
	"xorm.io/xorm"
)

// Fork: task and project templates (ticket "Modèles de tâches et de projets"). A template is a copy
// kept outside of any project, so it never shows up in lists, calendars or over CalDAV. It belongs
// to one user and does not follow later changes of the task or project it was made from.

// TemplateKind says what a template creates.
type TemplateKind string

// All kinds of templates
const (
	TemplateKindTask    TemplateKind = "task"
	TemplateKindProject TemplateKind = "project"
)

// MaxTasksPerTemplate bounds what a single request creates.
const MaxTasksPerTemplate = 1000

const (
	maxTemplateTitleLength = 250
	maxTemplateDays        = 36500
	templatePositionStep   = 1 << 16
	templateDateLayout     = "2006-01-02"
	templateTimeLayout     = "15:04:05"
)

// TemplateDate is a date without a calendar: a number of days after the start date picked when the
// template is used, at a time of day in the user's timezone.
type TemplateDate struct {
	Day  int    `json:"day" minimum:"-36500" maximum:"36500" doc:"Days after the start date. 0 is the start date itself."`
	Time string `json:"time" doc:"The time of day in the user's timezone, as HH:MM or HH:MM:SS."`
}

// TemplateReminder is either relative to a date of the task or a date of its own.
type TemplateReminder struct {
	Date           *TemplateDate    `json:"date,omitempty" doc:"When to remind. Only used without relative_to."`
	RelativePeriod int64            `json:"relative_period" doc:"Seconds after the date named by relative_to. Negative values remind before it."`
	RelativeTo     ReminderRelation `json:"relative_to" doc:"One of due_date, start_date, end_date, or empty for a reminder with its own date."`
}

// TemplateRelation links two tasks of the same template. Subtasks use TemplateTask.Parent instead.
type TemplateRelation struct {
	Kind RelationKind `json:"kind" doc:"One of blocking, precedes, duplicateof or related. The opposite direction is created with it."`
	Task int64        `json:"task" doc:"The id, in the template, of the other task."`
}

// TemplatePlacement is where a task sits in one of the template's views.
type TemplatePlacement struct {
	View     int     `json:"view" minimum:"0" doc:"The index of the view in the template's views."`
	Bucket   int     `json:"bucket" minimum:"-1" doc:"The index of the bucket in that view, or -1 for the default bucket."`
	Position float64 `json:"position" doc:"The position of the task in that view."`
}

// TemplateTask is a task to create.
type TemplateTask struct {
	ID              int64                `json:"id" minimum:"1" doc:"Identifies the task inside this template only."`
	Parent          int64                `json:"parent" minimum:"0" doc:"The id, in the template, of the task this one is a subtask of. 0 for none."`
	Title           string               `json:"title" minLength:"1" maxLength:"1000" doc:"The title of the task."`
	Description     string               `json:"description" doc:"The description of the task, as HTML."`
	Priority        int64                `json:"priority" doc:"The priority of the task, from 0 (unset) to 5."`
	HexColor        string               `json:"hex_color" maxLength:"7" doc:"The task color as a hex string without the leading '#'."`
	RepeatAfter     int64                `json:"repeat_after" minimum:"0" doc:"The interval in seconds this task repeats."`
	RepeatMode      TaskRepeatMode       `json:"repeat_mode" doc:"How the task repeats, see the task model."`
	EstimateMinutes int64                `json:"estimate_minutes" minimum:"0" maximum:"60000" doc:"How long the task should take, in minutes. 0 means no estimate."`
	StartDate       *TemplateDate        `json:"start_date,omitempty" doc:"When the task starts."`
	EndDate         *TemplateDate        `json:"end_date,omitempty" doc:"When the task ends."`
	DueDate         *TemplateDate        `json:"due_date,omitempty" doc:"When the task is due."`
	Reminders       []*TemplateReminder  `json:"reminders" doc:"The reminders of the task."`
	LabelIDs        []int64              `json:"label_ids" doc:"The labels of the task. Labels you can no longer see are left out when the template is used."`
	Relations       []*TemplateRelation  `json:"relations" doc:"Relations to other tasks of the template."`
	Placements      []*TemplatePlacement `json:"placements" doc:"Where the task sits in the views. A task without one goes to the end of the default bucket."`
}

func (t *TemplateTask) dates() []*TemplateDate {
	return []*TemplateDate{
		t.StartDate,
		t.EndDate,
		t.DueDate,
	}
}

// TemplateView is a view of the project to create.
type TemplateView struct {
	Title                   string                            `json:"title" doc:"The title of the view."`
	ViewKind                ProjectViewKind                   `json:"view_kind" doc:"The kind of the view."`
	Position                float64                           `json:"position" doc:"The position of the view."`
	Filter                  *TaskCollection                   `json:"filter" doc:"The filter of the view."`
	BucketConfigurationMode BucketConfigurationModeKind       `json:"bucket_configuration_mode" doc:"How the view fills its buckets."`
	BucketConfiguration     []*ProjectViewBucketConfiguration `json:"bucket_configuration" doc:"The filters of the buckets."`
	Buckets                 []*TemplateBucket                 `json:"buckets" doc:"The buckets of the view."`
	DefaultBucket           int                               `json:"default_bucket" doc:"The index of the bucket for new tasks, or -1."`
	DoneBucket              int                               `json:"done_bucket" doc:"The index of the bucket for done tasks, or -1."`
}

// TemplateBucket is a kanban column of the project to create.
type TemplateBucket struct {
	Title    string  `json:"title" doc:"The title of the bucket."`
	Limit    int64   `json:"limit" doc:"How many tasks the bucket can hold. 0 for no limit."`
	Position float64 `json:"position" doc:"The position of the bucket."`
}

// Template creates a task with its subtasks, or a project with its views and tasks.
type Template struct {
	ID              int64           `xorm:"bigint autoincr not null unique pk" json:"id" readOnly:"true" doc:"The unique, numeric id of this template."`
	OwnerID         int64           `xorm:"bigint not null index" json:"-"`
	Kind            TemplateKind    `xorm:"varchar(20) not null" json:"kind" readOnly:"true" enum:"task,project" doc:"What the template creates. Cannot be changed."`
	Title           string          `xorm:"varchar(250) not null" json:"title" minLength:"1" maxLength:"250" doc:"The name of the template."`
	Description     string          `xorm:"longtext null" json:"description" doc:"The description given to the created project. Not used by task templates."`
	HexColor        string          `xorm:"varchar(6) null" json:"hex_color" maxLength:"7" doc:"The color given to the created project. Not used by task templates."`
	Tasks           []*TemplateTask `xorm:"longtext json null" json:"tasks,omitempty" doc:"The tasks to create, parents before their subtasks. A task template has exactly one task without a parent. Left out of the list."`
	Views           []*TemplateView `xorm:"longtext json null" json:"views,omitempty" readOnly:"true" doc:"The views of the project to create. Left out of the list."`
	TaskCount       int64           `xorm:"bigint not null default 0" json:"task_count" readOnly:"true" doc:"How many tasks the template creates, subtasks included."`
	EstimateMinutes int64           `xorm:"bigint not null default 0" json:"estimate_minutes" readOnly:"true" doc:"The estimates of all tasks added up, in minutes."`
	HasDates        bool            `xorm:"not null default false" json:"has_dates" readOnly:"true" doc:"Whether any task has a date, so that the start date matters."`
	Created         time.Time       `xorm:"created not null" json:"created" readOnly:"true" doc:"When this template was created."`
	Updated         time.Time       `xorm:"updated not null" json:"updated" readOnly:"true" doc:"When this template was last updated."`
}

// TableName holds the table name
func (*Template) TableName() string {
	return "fork_templates"
}

// TemplateSource names the task or project to copy into a template.
type TemplateSource struct {
	Kind     TemplateKind `json:"kind" enum:"task,project" doc:"Whether source_id is a task or a project."`
	SourceID int64        `json:"source_id" minimum:"1" doc:"The task or project to copy."`
	Title    string       `json:"title,omitempty" maxLength:"250" doc:"The name of the template. Defaults to the title of the source, or to the current name when replacing a template."`
}

// TemplateUse holds the choices made when creating something from a template.
type TemplateUse struct {
	Title     string `json:"title,omitempty" maxLength:"250" doc:"The title of the created task or project. Defaults to the title in the template."`
	ProjectID int64  `json:"project_id,omitempty" doc:"The project a task is created in, or the parent of a created project (0 for none)."`
	StartDate string `json:"start_date,omitempty" doc:"The day the dates of the template count from, as YYYY-MM-DD in the user's timezone. Defaults to today."`
}

// TemplateResult says what was created.
type TemplateResult struct {
	ProjectID int64 `json:"project_id" doc:"The created project, or the project of the created task."`
	TaskID    int64 `json:"task_id" doc:"The created task. 0 for a project template."`
}

// ErrTemplateDoesNotExist is also returned for the templates of other users.
type ErrTemplateDoesNotExist struct {
	TemplateID int64
}

func (err ErrTemplateDoesNotExist) Error() string {
	return fmt.Sprintf("Template does not exist [TemplateID: %d]", err.TemplateID)
}

// ErrCodeTemplateDoesNotExist is far from the upstream codes, which keep growing.
const ErrCodeTemplateDoesNotExist = 90001

// HTTPError holds the http error description
func (err ErrTemplateDoesNotExist) HTTPError() web.HTTPError {
	return web.HTTPError{
		HTTPCode: http.StatusNotFound,
		Code:     ErrCodeTemplateDoesNotExist,
		Message:  "This template does not exist.",
	}
}

// ListTemplates returns the user's templates without their tasks and views.
func ListTemplates(s *xorm.Session, a web.Auth) ([]*Template, error) {
	u, err := user.GetFromAuth(a)
	if err != nil {
		return nil, err
	}
	templates := []*Template{}
	err = s.
		Where("owner_id = ?", u.ID).
		Omit("tasks", "views").
		OrderBy("title ASC, id ASC").
		Find(&templates)
	return templates, err
}

// GetTemplate returns one of the user's own templates.
func GetTemplate(s *xorm.Session, a web.Auth, templateID int64) (*Template, error) {
	u, err := user.GetFromAuth(a)
	if err != nil {
		return nil, err
	}
	template := &Template{}
	has, err := s.Where("id = ? AND owner_id = ?", templateID, u.ID).Get(template)
	if err != nil {
		return nil, err
	}
	if !has {
		return nil, ErrTemplateDoesNotExist{TemplateID: templateID}
	}
	return template, nil
}

// CreateTemplate copies a task or project the user can read into a new template.
func CreateTemplate(s *xorm.Session, a web.Auth, source *TemplateSource) (*Template, error) {
	template, err := captureTemplate(s, a, source)
	if err != nil {
		return nil, err
	}
	template.OwnerID = a.GetID()
	if _, err := s.Insert(template); err != nil {
		return nil, err
	}
	return template, nil
}

// ReplaceTemplate gives a template the content of another task or project.
func ReplaceTemplate(s *xorm.Session, a web.Auth, templateID int64, source *TemplateSource) (*Template, error) {
	existing, err := GetTemplate(s, a, templateID)
	if err != nil {
		return nil, err
	}
	if source.Kind != existing.Kind {
		return nil, InvalidFieldErrorWithMessage([]string{"kind"}, "A template cannot change its kind.")
	}
	if strings.TrimSpace(source.Title) == "" {
		source.Title = existing.Title
	}
	template, err := captureTemplate(s, a, source)
	if err != nil {
		return nil, err
	}
	return storeTemplate(s, existing, template)
}

// UpdateTemplate changes the name and the tasks of a template. The views stay as they were.
func UpdateTemplate(s *xorm.Session, a web.Auth, templateID int64, in *Template) (*Template, error) {
	existing, err := GetTemplate(s, a, templateID)
	if err != nil {
		return nil, err
	}
	template := &Template{
		Kind:  existing.Kind,
		Title: in.Title,
		Tasks: in.Tasks,
		Views: existing.Views,
	}
	if existing.Kind == TemplateKindProject {
		template.Description = in.Description
		template.HexColor = in.HexColor
	}
	if err := template.finish(); err != nil {
		return nil, err
	}
	return storeTemplate(s, existing, template)
}

func storeTemplate(s *xorm.Session, existing, template *Template) (*Template, error) {
	template.ID = existing.ID
	template.OwnerID = existing.OwnerID
	template.Created = existing.Created
	_, err := s.
		ID(existing.ID).
		Cols("title", "description", "hex_color", "tasks", "views", "task_count", "estimate_minutes", "has_dates").
		Update(template)
	return template, err
}

// DeleteTemplate removes a template. What was created from it stays.
func DeleteTemplate(s *xorm.Session, a web.Auth, templateID int64) error {
	template, err := GetTemplate(s, a, templateID)
	if err != nil {
		return err
	}
	_, err = s.ID(template.ID).Delete(&Template{})
	return err
}

// deleteTemplatesOfUser is part of the account deletion.
func deleteTemplatesOfUser(s *xorm.Session, userID int64) error {
	_, err := s.Where("owner_id = ?", userID).Delete(&Template{})
	return err
}

// finish validates the template and fills in what is derived from its tasks.
func (t *Template) finish() error {
	t.Title = strings.TrimSpace(t.Title)
	if t.Title == "" || utf8.RuneCountInString(t.Title) > maxTemplateTitleLength {
		return InvalidFieldErrorWithMessage([]string{"title"}, fmt.Sprintf("The name must be between 1 and %d characters long.", maxTemplateTitleLength))
	}
	t.HexColor = templateColor(t.HexColor)
	if err := t.validateTasks(); err != nil {
		return err
	}

	t.TaskCount = int64(len(t.Tasks))
	t.EstimateMinutes = 0
	t.HasDates = false
	for _, task := range t.Tasks {
		t.EstimateMinutes += task.EstimateMinutes
		for _, date := range task.dates() {
			t.HasDates = t.HasDates || date != nil
		}
		for _, reminder := range task.Reminders {
			t.HasDates = t.HasDates || reminder.Date != nil
		}
	}
	return nil
}

var templateColorRegex = regexp.MustCompile(`^[0-9a-fA-F]{6}$`)

// templateColor drops what is not a color: refusing it would keep old data out of templates.
func templateColor(color string) string {
	color = utils.NormalizeHex(color)
	if !templateColorRegex.MatchString(color) {
		return ""
	}
	return color
}

func (t *Template) validateTasks() error {
	if len(t.Tasks) > MaxTasksPerTemplate {
		return InvalidFieldErrorWithMessage([]string{"tasks"}, fmt.Sprintf("A template can have at most %d tasks.", MaxTasksPerTemplate))
	}

	known := make(map[int64]bool, len(t.Tasks))
	roots := 0
	for _, task := range t.Tasks {
		if task == nil || task.ID < 1 || known[task.ID] {
			return InvalidFieldErrorWithMessage([]string{"tasks"}, "Every task needs an id of its own.")
		}
		// Parents come first, which also rules out cycles.
		if task.Parent != 0 && !known[task.Parent] {
			return InvalidFieldErrorWithMessage([]string{"tasks"}, "A subtask must come after its parent.")
		}
		if task.Parent == 0 {
			roots++
		}
		known[task.ID] = true
		if err := task.validate(); err != nil {
			return err
		}
	}
	if t.Kind == TemplateKindTask && roots != 1 {
		return InvalidFieldErrorWithMessage([]string{"tasks"}, "A task template needs exactly one task without a parent.")
	}
	for _, task := range t.Tasks {
		for _, relation := range task.Relations {
			if relation == nil || !known[relation.Task] || relation.Task == task.ID || !isTemplateRelation(relation.Kind) {
				return InvalidFieldError([]string{"relations"})
			}
		}
	}
	return nil
}

func (t *TemplateTask) validate() error {
	t.Title = strings.TrimSpace(t.Title)
	t.HexColor = templateColor(t.HexColor)
	if t.Title == "" {
		return ErrTaskCannotBeEmpty{}
	}
	if err := validateTaskLimits(&Task{
		Title:     t.Title,
		Reminders: make([]*TaskReminder, len(t.Reminders)),
	}, nil); err != nil {
		return err
	}
	if err := validateRepeatAfter(t.RepeatAfter); err != nil {
		return err
	}
	switch {
	case t.RepeatMode < TaskRepeatModeDefault || t.RepeatMode > TaskRepeatModeFromCurrentDate:
		return InvalidFieldError([]string{"repeat_mode"})
	case t.EstimateMinutes < 0 || t.EstimateMinutes > MaxTaskEstimateMinutes:
		return InvalidFieldError([]string{"estimate_minutes"})
	}
	for _, date := range t.dates() {
		if !date.valid() {
			return InvalidFieldError([]string{"tasks"})
		}
	}
	for _, reminder := range t.Reminders {
		if reminder == nil {
			return InvalidFieldError([]string{"reminders"})
		}
		switch reminder.RelativeTo {
		case ReminderRelationDueDate, ReminderRelationStartDate, ReminderRelationEndDate:
			reminder.Date = nil
		case "":
			if reminder.Date == nil || !reminder.Date.valid() {
				return InvalidFieldError([]string{"reminders"})
			}
		default:
			return InvalidFieldError([]string{"reminders"})
		}
	}
	for _, placement := range t.Placements {
		if placement == nil {
			return InvalidFieldError([]string{"placements"})
		}
	}
	return nil
}

// isTemplateRelation keeps one direction of each relation, the other one is created with it.
func isTemplateRelation(kind RelationKind) bool {
	return kind == RelationKindBlocking ||
		kind == RelationKindPreceeds ||
		kind == RelationKindDuplicateOf ||
		kind == RelationKindRelated
}

func (d *TemplateDate) clock() (time.Time, error) {
	if clock, err := time.Parse(templateTimeLayout, d.Time); err == nil {
		return clock, nil
	}
	return time.Parse("15:04", d.Time)
}

// valid accepts a missing date.
func (d *TemplateDate) valid() bool {
	if d == nil {
		return true
	}
	_, err := d.clock()
	return err == nil && d.Day >= -maxTemplateDays && d.Day <= maxTemplateDays
}

// on returns the date for a start date, which carries the timezone.
func (d *TemplateDate) on(start time.Time) (time.Time, error) {
	if d == nil {
		return time.Time{}, nil
	}
	clock, err := d.clock()
	if err != nil {
		return time.Time{}, err
	}
	// Days and not hours, so that the time of day survives a daylight saving change.
	return time.Date(start.Year(), start.Month(), start.Day()+d.Day, clock.Hour(), clock.Minute(), clock.Second(), 0, start.Location()), nil
}

func civilDay(date time.Time) time.Time {
	return time.Date(date.Year(), date.Month(), date.Day(), 0, 0, 0, 0, time.UTC)
}

func newTemplateDate(date, anchor time.Time) *TemplateDate {
	if date.IsZero() {
		return nil
	}
	local := date.In(anchor.Location())
	return &TemplateDate{
		Day:  int(civilDay(local).Sub(civilDay(anchor)) / (24 * time.Hour)),
		Time: local.Format(templateTimeLayout),
	}
}

func templateLocation(s *xorm.Session, a web.Auth) (*time.Location, error) {
	u, err := user.GetUserByID(s, a.GetID())
	if err != nil {
		return nil, err
	}
	if u.Timezone == "" {
		return config.GetTimeZone(), nil
	}
	location, err := time.LoadLocation(u.Timezone)
	if err != nil {
		return config.GetTimeZone(), nil //nolint:nilerr // same fallback as for a user without a timezone
	}
	return location, nil
}

func captureTemplate(s *xorm.Session, a web.Auth, source *TemplateSource) (*Template, error) {
	if _, err := user.GetFromAuth(a); err != nil {
		return nil, err
	}
	location, err := templateLocation(s, a)
	if err != nil {
		return nil, err
	}

	var template *Template
	switch source.Kind {
	case TemplateKindTask:
		template, err = captureTask(s, a, source.SourceID, location)
	case TemplateKindProject:
		template, err = captureProject(s, a, source.SourceID, location)
	default:
		return nil, InvalidFieldError([]string{"kind"})
	}
	if err != nil {
		return nil, err
	}
	if title := strings.TrimSpace(source.Title); title != "" {
		template.Title = title
	} else if runes := []rune(template.Title); len(runes) > maxTemplateTitleLength {
		template.Title = string(runes[:maxTemplateTitleLength])
	}
	return template, template.finish()
}

func captureTask(s *xorm.Session, a web.Auth, taskID int64, location *time.Location) (*Template, error) {
	root := &Task{ID: taskID}
	can, _, err := root.CanRead(s, a)
	if err != nil {
		return nil, err
	}
	if !can {
		return nil, ErrGenericForbidden{}
	}
	accessible, err := accessibleProjectIDsCond(s, a, "project_id")
	if err != nil {
		return nil, err
	}

	// Level by level, so that parents come before their subtasks.
	tasks := []*Task{}
	seen := map[int64]bool{taskID: true}
	level := []int64{taskID}
	for len(level) > 0 {
		found := []*Task{}
		if err := s.Where(builder.And(accessible, builder.In("id", level))).Find(&found); err != nil {
			return nil, err
		}
		slices.SortFunc(found, func(a, b *Task) int {
			return cmp.Compare(slices.Index(level, a.ID), slices.Index(level, b.ID))
		})
		tasks = append(tasks, found...)
		if len(tasks) > MaxTasksPerTemplate {
			break // refused by the validation
		}

		ids := make([]int64, 0, len(found))
		for _, task := range found {
			ids = append(ids, task.ID)
		}
		children := []*TaskRelation{}
		err := s.
			Where(builder.And(builder.In("task_id", ids), builder.Eq{"relation_kind": RelationKindSubtask})).
			OrderBy("id ASC").
			Find(&children)
		if err != nil {
			return nil, err
		}
		level = level[:0:0]
		for _, child := range children {
			if !seen[child.OtherTaskID] {
				seen[child.OtherTaskID] = true
				level = append(level, child.OtherTaskID)
			}
		}
	}

	template := &Template{Kind: TemplateKindTask}
	if len(tasks) > 0 {
		template.Title = tasks[0].Title
	}
	template.Tasks, _, err = captureTasks(s, tasks, location)
	if err == nil && len(template.Tasks) > 0 {
		// The task may itself be a subtask of a task outside of the template.
		template.Tasks[0].Parent = 0
	}
	return template, err
}

func captureProject(s *xorm.Session, a web.Auth, projectID int64, location *time.Location) (*Template, error) {
	project := &Project{ID: projectID}
	// Saved filters and favorites have negative ids and no tasks of their own.
	if projectID < 1 {
		return nil, ErrProjectDoesNotExist{ID: projectID}
	}
	can, _, err := project.CanRead(s, a)
	if err != nil {
		return nil, err
	}
	if !can {
		return nil, ErrGenericForbidden{}
	}

	tasks := []*Task{}
	if err := s.Where("project_id = ?", projectID).OrderBy("`index` ASC").Limit(MaxTasksPerTemplate + 1).Find(&tasks); err != nil {
		return nil, err
	}
	views, err := getViewsForProject(s, projectID)
	if err != nil {
		return nil, err
	}

	template := &Template{
		Kind:        TemplateKindProject,
		Title:       project.Title,
		Description: withoutAttachmentImages(project.Description),
		HexColor:    project.HexColor,
	}
	if len(tasks) > MaxTasksPerTemplate {
		return nil, InvalidFieldErrorWithMessage([]string{"tasks"}, fmt.Sprintf("A template can have at most %d tasks.", MaxTasksPerTemplate))
	}
	captured, byTaskID, err := captureTasks(s, tasks, location)
	if err != nil {
		return nil, err
	}
	template.Views, err = captureViews(s, views, byTaskID)
	if err != nil {
		return nil, err
	}
	template.Tasks = parentsFirst(captured)
	return template, nil
}

// parentsFirst sorts tasks like the first view shows them, each followed by its subtasks.
func parentsFirst(tasks []*TemplateTask) []*TemplateTask {
	position := func(task *TemplateTask) float64 {
		for _, placement := range task.Placements {
			if placement.View == 0 {
				return placement.Position
			}
		}
		return 0
	}
	children := make(map[int64][]*TemplateTask)
	for _, task := range tasks {
		children[task.Parent] = append(children[task.Parent], task)
	}
	for _, siblings := range children {
		slices.SortStableFunc(siblings, func(a, b *TemplateTask) int {
			return cmp.Compare(position(a), position(b))
		})
	}

	sorted := make([]*TemplateTask, 0, len(tasks))
	placed := make(map[int64]bool, len(tasks))
	var add func(parent int64)
	add = func(parent int64) {
		for _, task := range children[parent] {
			if placed[task.ID] {
				continue
			}
			placed[task.ID] = true
			sorted = append(sorted, task)
			add(task.ID)
		}
	}
	add(0)
	// Old data can hold subtask cycles, which no root leads to.
	for _, task := range tasks {
		if !placed[task.ID] {
			placed[task.ID] = true
			task.Parent = 0
			sorted = append(sorted, task)
			add(task.ID)
		}
	}
	return sorted
}

// An attachment stays with its task, so its image would break as soon as that task is gone.
var attachmentImageRegex = regexp.MustCompile(`<img\b[^>]*/tasks/\d+/attachments/\d+[^>]*>`)

func withoutAttachmentImages(html string) string {
	return attachmentImageRegex.ReplaceAllString(html, "")
}

func templateAnchor(tasks []*Task, reminders []*TaskReminder, location *time.Location) time.Time {
	var anchor time.Time
	earliest := func(dates ...time.Time) {
		for _, date := range dates {
			if !date.IsZero() && (anchor.IsZero() || date.Before(anchor)) {
				anchor = date
			}
		}
	}
	for _, task := range tasks {
		earliest(task.StartDate, task.DueDate, task.EndDate)
	}
	if anchor.IsZero() {
		for _, reminder := range reminders {
			earliest(reminder.Reminder)
		}
	}
	return anchor.In(location)
}

func captureTasks(s *xorm.Session, tasks []*Task, location *time.Location) (captured []*TemplateTask, byTaskID map[int64]*TemplateTask, err error) {
	captured = make([]*TemplateTask, 0, len(tasks))
	byTaskID = make(map[int64]*TemplateTask, len(tasks))
	if len(tasks) == 0 {
		return captured, byTaskID, nil
	}
	taskIDs := make([]int64, 0, len(tasks))
	for _, task := range tasks {
		taskIDs = append(taskIDs, task.ID)
	}

	reminders := []*TaskReminder{}
	if err := s.In("task_id", taskIDs).OrderBy("reminder ASC, id ASC").Find(&reminders); err != nil {
		return nil, nil, err
	}
	anchor := templateAnchor(tasks, reminders, location)

	for i, task := range tasks {
		one := &TemplateTask{
			ID:          int64(i + 1),
			Title:       task.Title,
			Description: withoutAttachmentImages(task.Description),
			Priority:    task.Priority,
			HexColor:    task.HexColor,
			RepeatAfter: task.RepeatAfter,
			RepeatMode:  task.RepeatMode,
			StartDate:   newTemplateDate(task.StartDate, anchor),
			EndDate:     newTemplateDate(task.EndDate, anchor),
			DueDate:     newTemplateDate(task.DueDate, anchor),
			Reminders:   []*TemplateReminder{},
			LabelIDs:    []int64{},
			Relations:   []*TemplateRelation{},
			Placements:  []*TemplatePlacement{},
		}
		captured = append(captured, one)
		byTaskID[task.ID] = one
	}

	for _, reminder := range reminders {
		one := &TemplateReminder{
			RelativePeriod: reminder.RelativePeriod,
			RelativeTo:     reminder.RelativeTo,
		}
		if reminder.RelativeTo == "" {
			one.RelativePeriod = 0
			one.Date = newTemplateDate(reminder.Reminder, anchor)
		}
		byTaskID[reminder.TaskID].Reminders = append(byTaskID[reminder.TaskID].Reminders, one)
	}

	labels := []*LabelTask{}
	if err := s.In("task_id", taskIDs).OrderBy("id ASC").Find(&labels); err != nil {
		return nil, nil, err
	}
	for _, label := range labels {
		byTaskID[label.TaskID].LabelIDs = append(byTaskID[label.TaskID].LabelIDs, label.LabelID)
	}

	estimates := []*TaskEstimate{}
	if err := s.In("task_id", taskIDs).Find(&estimates); err != nil {
		return nil, nil, err
	}
	for _, estimate := range estimates {
		byTaskID[estimate.TaskID].EstimateMinutes = estimate.Minutes
	}

	relations := []*TaskRelation{}
	if err := s.In("task_id", taskIDs).OrderBy("id ASC").Find(&relations); err != nil {
		return nil, nil, err
	}
	for _, relation := range relations {
		other, exists := byTaskID[relation.OtherTaskID]
		if !exists || relation.OtherTaskID == relation.TaskID {
			continue
		}
		task := byTaskID[relation.TaskID]
		switch {
		case relation.RelationKind == RelationKindParenttask:
			// A task shows below one parent only.
			if task.Parent == 0 {
				task.Parent = other.ID
			}
		// "related" is stored in both directions with the same kind.
		case relation.RelationKind == RelationKindRelated && task.ID > other.ID:
		case isTemplateRelation(relation.RelationKind):
			task.Relations = append(task.Relations, &TemplateRelation{
				Kind: relation.RelationKind,
				Task: other.ID,
			})
		}
	}
	return captured, byTaskID, nil
}

func captureViews(s *xorm.Session, views []*ProjectView, byTaskID map[int64]*TemplateTask) ([]*TemplateView, error) {
	captured := make([]*TemplateView, 0, len(views))
	if len(views) == 0 {
		return captured, nil
	}
	viewIndexes := make(map[int64]int, len(views))
	viewIDs := make([]int64, 0, len(views))
	for i, view := range views {
		viewIndexes[view.ID] = i
		viewIDs = append(viewIDs, view.ID)
		captured = append(captured, &TemplateView{
			Title:                   view.Title,
			ViewKind:                view.ViewKind,
			Position:                view.Position,
			Filter:                  view.Filter,
			BucketConfigurationMode: view.BucketConfigurationMode,
			BucketConfiguration:     view.BucketConfiguration,
			Buckets:                 []*TemplateBucket{},
			DefaultBucket:           -1,
			DoneBucket:              -1,
		})
	}

	buckets := []*Bucket{}
	if err := s.In("project_view_id", viewIDs).OrderBy("position ASC, id ASC").Find(&buckets); err != nil {
		return nil, err
	}
	bucketIndexes := make(map[int64]int, len(buckets))
	for _, bucket := range buckets {
		view := captured[viewIndexes[bucket.ProjectViewID]]
		index := len(view.Buckets)
		bucketIndexes[bucket.ID] = index
		view.Buckets = append(view.Buckets, &TemplateBucket{
			Title:    bucket.Title,
			Limit:    bucket.Limit,
			Position: bucket.Position,
		})
		if views[viewIndexes[bucket.ProjectViewID]].DefaultBucketID == bucket.ID {
			view.DefaultBucket = index
		}
		if views[viewIndexes[bucket.ProjectViewID]].DoneBucketID == bucket.ID {
			view.DoneBucket = index
		}
	}

	type placementKey struct{ taskID, viewID int64 }
	taskBuckets := []*TaskBucket{}
	if err := s.In("project_view_id", viewIDs).Find(&taskBuckets); err != nil {
		return nil, err
	}
	bucketOf := make(map[placementKey]int, len(taskBuckets))
	for _, taskBucket := range taskBuckets {
		index, exists := bucketIndexes[taskBucket.BucketID]
		// Every task starts over as not done, so none of them can start in the done bucket.
		if exists && index != captured[viewIndexes[taskBucket.ProjectViewID]].DoneBucket {
			bucketOf[placementKey{taskBucket.TaskID, taskBucket.ProjectViewID}] = index
		}
	}

	positions := []*TaskPosition{}
	if err := s.In("project_view_id", viewIDs).OrderBy("project_view_id ASC, task_id ASC").Find(&positions); err != nil {
		return nil, err
	}
	last := make(map[int64]float64, len(views))
	for _, position := range positions {
		task, exists := byTaskID[position.TaskID]
		if !exists {
			continue // in the trash
		}
		last[position.ProjectViewID] = max(last[position.ProjectViewID], position.Position)
		bucket, exists := bucketOf[placementKey{position.TaskID, position.ProjectViewID}]
		if !exists {
			bucket = -1
		}
		task.Placements = append(task.Placements, &TemplatePlacement{
			View:     viewIndexes[position.ProjectViewID],
			Bucket:   bucket,
			Position: position.Position,
		})
		delete(bucketOf, placementKey{position.TaskID, position.ProjectViewID})
	}
	// Positions are only stored once they are needed, a task without one can still have a bucket.
	for _, taskBucket := range taskBuckets {
		task := byTaskID[taskBucket.TaskID]
		bucket, exists := bucketOf[placementKey{taskBucket.TaskID, taskBucket.ProjectViewID}]
		if task == nil || !exists {
			continue
		}
		last[taskBucket.ProjectViewID] += templatePositionStep
		task.Placements = append(task.Placements, &TemplatePlacement{
			View:     viewIndexes[taskBucket.ProjectViewID],
			Bucket:   bucket,
			Position: last[taskBucket.ProjectViewID],
		})
	}
	return captured, nil
}

// UseTemplate creates a task or project from one of the user's templates.
func UseTemplate(s *xorm.Session, a web.Auth, templateID int64, in *TemplateUse) (*TemplateResult, error) {
	template, err := GetTemplate(s, a, templateID)
	if err != nil {
		return nil, err
	}
	location, err := templateLocation(s, a)
	if err != nil {
		return nil, err
	}
	start := time.Now().In(location)
	if in.StartDate != "" {
		start, err = time.ParseInLocation(templateDateLayout, in.StartDate, location)
		if err != nil {
			return nil, InvalidFieldError([]string{"start_date"})
		}
	}
	title := strings.TrimSpace(in.Title)
	if utf8.RuneCountInString(title) > maxTemplateTitleLength {
		return nil, InvalidFieldError([]string{"title"})
	}

	if template.Kind == TemplateKindTask {
		can, err := (&Task{ProjectID: in.ProjectID}).CanCreate(s, a)
		if err != nil {
			return nil, err
		}
		if !can {
			return nil, ErrGenericForbidden{}
		}
		if title != "" {
			template.Tasks[0].Title = title
		}
		tasks, err := template.createTasks(s, a, in.ProjectID, start)
		if err != nil {
			return nil, err
		}
		return &TemplateResult{
			ProjectID: in.ProjectID,
			TaskID:    tasks[0].ID,
		}, nil
	}

	if in.ProjectID < 0 {
		return nil, InvalidFieldError([]string{"project_id"})
	}
	if title == "" {
		title = template.Title
	}
	project := &Project{
		Title:           title,
		Description:     template.Description,
		HexColor:        template.HexColor,
		ParentProjectID: &in.ProjectID,
	}
	can, err := project.CanCreate(s, a)
	if err != nil {
		return nil, err
	}
	if !can {
		return nil, ErrGenericForbidden{}
	}
	if err := CreateProject(s, project, a, false, false); err != nil {
		return nil, err
	}
	// The project has no views yet, which leaves placing the tasks to createViews.
	tasks, err := template.createTasks(s, a, project.ID, start)
	if err != nil {
		return nil, err
	}
	if err := template.createViews(s, a, project.ID, tasks); err != nil {
		return nil, err
	}
	return &TemplateResult{ProjectID: project.ID}, nil
}

func (t *TemplateTask) toTask(start time.Time) (task *Task, err error) {
	task = &Task{
		Title:       t.Title,
		Description: t.Description,
		Priority:    t.Priority,
		HexColor:    t.HexColor,
		RepeatAfter: t.RepeatAfter,
		RepeatMode:  t.RepeatMode,
	}
	if task.StartDate, err = t.StartDate.on(start); err != nil {
		return nil, err
	}
	if task.EndDate, err = t.EndDate.on(start); err != nil {
		return nil, err
	}
	if task.DueDate, err = t.DueDate.on(start); err != nil {
		return nil, err
	}
	for _, reminder := range t.Reminders {
		date, err := reminder.Date.on(start)
		if err != nil {
			return nil, err
		}
		task.Reminders = append(task.Reminders, &TaskReminder{
			Reminder:       date,
			RelativePeriod: reminder.RelativePeriod,
			RelativeTo:     reminder.RelativeTo,
		})
	}
	return task, nil
}

// createTasks returns the created tasks in the order of the template.
func (t *Template) createTasks(s *xorm.Session, a web.Auth, projectID int64, start time.Time) ([]*Task, error) {
	tasks := make([]*Task, 0, len(t.Tasks))
	for _, one := range t.Tasks {
		task, err := one.toTask(start)
		if err != nil {
			return nil, err
		}
		tasks = append(tasks, task)
	}
	if err := unwrapBulkCreateError(createTasks(s, projectID, tasks, a, false, true, false)); err != nil {
		return nil, err
	}

	createdIDs := make(map[int64]int64, len(tasks))
	for i, one := range t.Tasks {
		createdIDs[one.ID] = tasks[i].ID
	}
	if err := t.createTaskDetails(s, a, createdIDs); err != nil {
		return nil, err
	}
	return tasks, nil
}

func (t *Template) createTaskDetails(s *xorm.Session, a web.Auth, createdIDs map[int64]int64) error {
	visible, err := labelVisibleCond(s, a)
	if err != nil {
		return err
	}
	labelIDs := []int64{}
	for _, one := range t.Tasks {
		labelIDs = append(labelIDs, one.LabelIDs...)
	}
	labels := make(map[int64]*Label)
	if len(labelIDs) > 0 {
		if err := s.Where(builder.And(builder.In("labels.id", labelIDs), visible)).Find(&labels); err != nil {
			return err
		}
	}

	for _, one := range t.Tasks {
		taskID := createdIDs[one.ID]
		added := make(map[int64]bool, len(one.LabelIDs))
		for _, labelID := range one.LabelIDs {
			if labels[labelID] == nil || added[labelID] {
				continue
			}
			added[labelID] = true
			if _, err := s.Insert(&LabelTask{
				TaskID:  taskID,
				LabelID: labelID,
			}); err != nil {
				return err
			}
		}
		if one.EstimateMinutes > 0 {
			if _, err := s.Insert(&TaskEstimate{
				TaskID:  taskID,
				Minutes: one.EstimateMinutes,
			}); err != nil {
				return err
			}
		}
		relations := one.Relations
		if one.Parent != 0 {
			relations = append([]*TemplateRelation{{
				Kind: RelationKindParenttask,
				Task: one.Parent,
			}}, relations...)
		}
		for _, relation := range relations {
			err := (&TaskRelation{
				TaskID:       taskID,
				OtherTaskID:  createdIDs[relation.Task],
				RelationKind: relation.Kind,
			}).create(s, a, false)
			if err != nil && !IsErrRelationAlreadyExists(err) {
				return err
			}
		}
	}
	return nil
}

func (t *Template) createViews(s *xorm.Session, a web.Auth, projectID int64, tasks []*Task) error {
	for index, one := range t.Views {
		view := &ProjectView{
			Title:                   one.Title,
			ProjectID:               projectID,
			ViewKind:                one.ViewKind,
			Position:                one.Position,
			Filter:                  one.Filter,
			BucketConfigurationMode: one.BucketConfigurationMode,
			BucketConfiguration:     one.BucketConfiguration,
		}
		if err := createProjectView(s, view, a, false, false); err != nil {
			return err
		}

		bucketIDs := make([]int64, 0, len(one.Buckets))
		for _, oneBucket := range one.Buckets {
			bucket := &Bucket{
				Title:         oneBucket.Title,
				Limit:         oneBucket.Limit,
				Position:      oneBucket.Position,
				ProjectID:     projectID,
				ProjectViewID: view.ID,
			}
			if err := bucket.Create(s, a); err != nil {
				return err
			}
			bucketIDs = append(bucketIDs, bucket.ID)
		}
		if one.DefaultBucket >= 0 && one.DefaultBucket < len(bucketIDs) {
			view.DefaultBucketID = bucketIDs[one.DefaultBucket]
		}
		if one.DoneBucket >= 0 && one.DoneBucket < len(bucketIDs) {
			view.DoneBucketID = bucketIDs[one.DoneBucket]
		}
		if len(bucketIDs) > 0 {
			if _, err := s.ID(view.ID).Cols("default_bucket_id", "done_bucket_id").Update(view); err != nil {
				return err
			}
		}
		if err := t.placeTasks(s, index, view, bucketIDs, tasks); err != nil {
			return err
		}
	}
	return nil
}

func (t *Template) placeTasks(s *xorm.Session, viewIndex int, view *ProjectView, bucketIDs []int64, tasks []*Task) error {
	placements := make([]*TemplatePlacement, len(t.Tasks))
	last := 0.0
	for i, one := range t.Tasks {
		for _, placement := range one.Placements {
			if placement.View == viewIndex {
				placements[i] = placement
				last = max(last, placement.Position)
			}
		}
	}

	defaultBucketID := view.DefaultBucketID
	if defaultBucketID == 0 && len(bucketIDs) > 0 {
		defaultBucketID = bucketIDs[0]
	}
	usesBuckets := view.ViewKind == ProjectViewKindKanban &&
		view.BucketConfigurationMode == BucketConfigurationModeManual &&
		len(bucketIDs) > 0

	positions := make([]*TaskPosition, 0, len(tasks))
	taskIDsByBucket := make(map[int64][]int64)
	for i, task := range tasks {
		position, bucketID := 0.0, defaultBucketID
		if placement := placements[i]; placement != nil {
			position = placement.Position
			if placement.Bucket >= 0 && placement.Bucket < len(bucketIDs) {
				bucketID = bucketIDs[placement.Bucket]
			}
		} else {
			// Added to the template by hand
			last += templatePositionStep
			position = last
		}
		positions = append(positions, &TaskPosition{
			TaskID:        task.ID,
			ProjectViewID: view.ID,
			Position:      position,
		})
		taskIDsByBucket[bucketID] = append(taskIDsByBucket[bucketID], task.ID)
	}
	if len(positions) > 0 {
		if err := bulkInsertTaskPositions(s, positions, false); err != nil {
			return err
		}
	}
	if !usesBuckets {
		return nil
	}
	for bucketID, taskIDs := range taskIDsByBucket {
		if err := insertTaskBuckets(s, view.ID, bucketID, taskIDs); err != nil {
			return err
		}
	}
	return nil
}
