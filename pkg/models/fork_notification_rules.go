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
	"context"
	"encoding/json"
	"slices"
	"strconv"
	"time"

	"code.vikunja.io/api/pkg/config"
	"code.vikunja.io/api/pkg/db"
	"code.vikunja.io/api/pkg/events"
	"code.vikunja.io/api/pkg/i18n"
	"code.vikunja.io/api/pkg/log"
	"code.vikunja.io/api/pkg/notifications"
	"code.vikunja.io/api/pkg/user"
	"code.vikunja.io/api/pkg/web"

	"github.com/ThreeDotsLabs/watermill/message"
	"xorm.io/builder"
	"xorm.io/xorm"
)

// Fork feature: per-project notification routing.
//
// For each project a user picks, per event, the channels that receive it:
// ntfy, e-mail, or any of their user-level webhooks (created in
// Settings › Notifications). Rules can optionally apply to sub-projects.
// Rules are personal: every user only routes events for themselves.

// Notification channels a rule can target.
const (
	NotificationChannelNtfy    = "ntfy"
	NotificationChannelEmail   = "email"
	NotificationChannelWebhook = "webhook"
)

// forkNotifyKeys maps every routable event to the i18n key of its one-line description.
// The keys are written out literally so the translation checker sees them.
var forkNotifyKeys = map[string]string{
	"task.created":            "fork.notify.task_created",
	"task.updated":            "fork.notify.task_updated",
	"task.deleted":            "fork.notify.task_deleted",
	"task.restored":           "fork.notify.task_restored",
	"task.assignee.created":   "fork.notify.task_assignee_created",
	"task.assignee.deleted":   "fork.notify.task_assignee_deleted",
	"task.comment.created":    "fork.notify.task_comment_created",
	"task.comment.edited":     "fork.notify.task_comment_edited",
	"task.comment.deleted":    "fork.notify.task_comment_deleted",
	"task.attachment.created": "fork.notify.task_attachment_created",
	"task.attachment.deleted": "fork.notify.task_attachment_deleted",
	"task.relation.created":   "fork.notify.task_relation_created",
	"task.relation.deleted":   "fork.notify.task_relation_deleted",
	"task.reminder.fired":     "fork.notify.task_reminder_fired",
	"task.overdue":            "fork.notify.task_overdue",
	"project.updated":         "fork.notify.project_updated",
	"project.deleted":         "fork.notify.project_deleted",
	"project.restored":        "fork.notify.project_restored",
	"project.shared.user":     "fork.notify.project_shared_user",
	"project.shared.team":     "fork.notify.project_shared_team",
}

// forkTargetedEvents only ever notify the user named in the event (reminders, overdue).
var forkTargetedEvents = map[string]bool{
	"task.reminder.fired": true,
	"task.overdue":        true,
}

// GetRoutableNotificationEvents returns the sorted event names a project rule may use.
func GetRoutableNotificationEvents() []string {
	evts := make([]string, 0, len(forkNotifyKeys))
	for e := range forkNotifyKeys {
		evts = append(evts, e)
	}
	slices.Sort(evts)
	return evts
}

// ProjectNotificationRule sends one event of one project to one channel of one user.
type ProjectNotificationRule struct {
	ID        int64     `xorm:"bigint autoincr not null unique pk" json:"-"`
	UserID    int64     `xorm:"bigint not null index" json:"-"`
	ProjectID int64     `xorm:"bigint not null index" json:"-"`
	Event     string    `xorm:"varchar(100) not null" json:"event" doc:"The event name, one of the routable events."`
	Channel   string    `xorm:"varchar(20) not null" json:"channel" enum:"ntfy,email,webhook" doc:"Where the event is sent."`
	WebhookID int64     `xorm:"bigint not null default 0" json:"webhook_id,omitempty" doc:"The user webhook receiving the event. Only used with the webhook channel."`
	Created   time.Time `xorm:"created not null" json:"-"`
}

// TableName holds the table name
func (*ProjectNotificationRule) TableName() string {
	return "fork_project_notification_rules"
}

// ProjectNotificationSettings is a user's routing configuration for one project.
type ProjectNotificationSettings struct {
	ID              int64  `xorm:"bigint autoincr not null unique pk" json:"-"`
	UserID          int64  `xorm:"bigint not null unique(fork_pns_user_project)" json:"-"`
	ProjectID       int64  `xorm:"bigint not null index unique(fork_pns_user_project)" json:"project_id" readOnly:"true" doc:"The project these rules belong to."`
	NtfyTopic       string `xorm:"varchar(250) null" json:"ntfy_topic" maxLength:"64" doc:"Optional ntfy topic for this project. Empty uses the topic from the user's ntfy settings."`
	IncludeChildren bool   `xorm:"not null default false" json:"include_children" doc:"Whether the rules also apply to events of all sub-projects."`

	Rules []*ProjectNotificationRule `xorm:"-" json:"rules" doc:"Every event × channel pair that is enabled. Replaced as a whole on update."`

	Created time.Time `xorm:"created not null" json:"-"`
	Updated time.Time `xorm:"updated not null" json:"-"`
}

// TableName holds the table name
func (*ProjectNotificationSettings) TableName() string {
	return "fork_project_notification_settings"
}

func canReadProjectForRules(s *xorm.Session, a web.Auth, projectID int64) error {
	if _, isLinkShare := a.(*LinkSharing); isLinkShare {
		return ErrGenericForbidden{}
	}
	p := &Project{ID: projectID}
	can, _, err := p.CanRead(s, a)
	if err != nil {
		return err
	}
	if !can {
		return ErrGenericForbidden{}
	}
	return nil
}

// GetProjectNotificationSettings returns the current user's rules for a project.
func GetProjectNotificationSettings(s *xorm.Session, a web.Auth, projectID int64) (*ProjectNotificationSettings, error) {
	if err := canReadProjectForRules(s, a, projectID); err != nil {
		return nil, err
	}
	settings := &ProjectNotificationSettings{}
	has, err := s.Where("user_id = ? AND project_id = ?", a.GetID(), projectID).Get(settings)
	if err != nil {
		return nil, err
	}
	if !has {
		settings = &ProjectNotificationSettings{UserID: a.GetID(), ProjectID: projectID}
	}
	settings.Rules = []*ProjectNotificationRule{}
	err = s.Where("user_id = ? AND project_id = ?", a.GetID(), projectID).
		OrderBy("event ASC, channel ASC, webhook_id ASC").
		Find(&settings.Rules)
	return settings, err
}

// ReplaceProjectNotificationSettings stores the current user's rules for a project, replacing all previous ones.
func ReplaceProjectNotificationSettings(s *xorm.Session, a web.Auth, projectID int64, in *ProjectNotificationSettings) (*ProjectNotificationSettings, error) {
	if err := canReadProjectForRules(s, a, projectID); err != nil {
		return nil, err
	}
	if !validNtfyTopic(in.NtfyTopic) {
		return nil, InvalidFieldError([]string{"ntfy_topic"})
	}

	userWebhookIDs := []int64{}
	err := s.Table(&Webhook{}).
		Where("user_id = ? AND (project_id IS NULL OR project_id = 0)", a.GetID()).
		Cols("id").
		Find(&userWebhookIDs)
	if err != nil {
		return nil, err
	}

	type ruleKey struct {
		event, channel string
		webhookID      int64
	}
	seen := map[ruleKey]bool{}
	rules := make([]*ProjectNotificationRule, 0, len(in.Rules))
	for _, r := range in.Rules {
		if r == nil {
			continue
		}
		if _, ok := forkNotifyKeys[r.Event]; !ok {
			return nil, InvalidFieldError([]string{"rules.event"})
		}
		switch r.Channel {
		case NotificationChannelNtfy, NotificationChannelEmail:
			r.WebhookID = 0
		case NotificationChannelWebhook:
			if !slices.Contains(userWebhookIDs, r.WebhookID) {
				return nil, InvalidFieldError([]string{"rules.webhook_id"})
			}
		default:
			return nil, InvalidFieldError([]string{"rules.channel"})
		}
		k := ruleKey{r.Event, r.Channel, r.WebhookID}
		if seen[k] {
			continue
		}
		seen[k] = true
		rules = append(rules, &ProjectNotificationRule{
			UserID:    a.GetID(),
			ProjectID: projectID,
			Event:     r.Event,
			Channel:   r.Channel,
			WebhookID: r.WebhookID,
		})
	}

	if _, err := s.Where("user_id = ? AND project_id = ?", a.GetID(), projectID).Delete(&ProjectNotificationRule{}); err != nil {
		return nil, err
	}
	if len(rules) > 0 {
		if _, err := s.Insert(&rules); err != nil {
			return nil, err
		}
	}

	settings := &ProjectNotificationSettings{}
	has, err := s.Where("user_id = ? AND project_id = ?", a.GetID(), projectID).Get(settings)
	if err != nil {
		return nil, err
	}
	settings.NtfyTopic = in.NtfyTopic
	settings.IncludeChildren = in.IncludeChildren
	if has {
		_, err = s.ID(settings.ID).Cols("ntfy_topic", "include_children").Update(settings)
	} else {
		settings.UserID = a.GetID()
		settings.ProjectID = projectID
		_, err = s.Insert(settings)
	}
	if err != nil {
		return nil, err
	}
	settings.Rules = rules
	return settings, nil
}

// deleteNotificationRulesForWebhook removes the rules pointing at a deleted webhook.
func deleteNotificationRulesForWebhook(s *xorm.Session, webhookID int64) error {
	_, err := s.Where("channel = ? AND webhook_id = ?", NotificationChannelWebhook, webhookID).Delete(&ProjectNotificationRule{})
	return err
}

///////
// Routing

// registerForkNotificationRouter listens on every routable event.
func registerForkNotificationRouter() {
	for _, name := range GetRoutableNotificationEvents() {
		events.RegisterListener(name, &NotificationRouter{EventName: name})
	}
}

// NotificationRouter delivers an event to the channels chosen in the project rules.
type NotificationRouter struct {
	EventName string
}

// Name defines the name for the NotificationRouter listener
func (r *NotificationRouter) Name() string {
	return "fork.notification.router." + r.EventName
}

// routedEventView is the typed subset of an event payload used to build messages.
type routedEventView struct {
	Task    *Task      `json:"task"`
	Project *Project   `json:"project"`
	Doer    *user.User `json:"doer"`
	User    *user.User `json:"user"`
}

type routedTarget struct {
	ntfyTopic string
	ntfy      bool
	email     bool
	webhooks  []int64
}

// Handle is executed when one of the routable events fires
func (r *NotificationRouter) Handle(msg *message.Message) (err error) {
	var event map[string]interface{}
	if err = json.Unmarshal(msg.Payload, &event); err != nil {
		return err
	}
	view := &routedEventView{}
	if err = json.Unmarshal(msg.Payload, view); err != nil {
		return err
	}

	s := db.NewSession()
	defer s.Close()

	projectID, err := getProjectIDForEvent(s, event)
	if err != nil {
		return err
	}
	if projectID <= 0 {
		return nil
	}
	projectIDs, err := webhookProjectIDs(s, projectID)
	if err != nil {
		return err
	}
	projectIDs = append(projectIDs, popEventAncestorIDs(event)...)

	targets, err := r.collectTargets(s, projectID, projectIDs, view)
	if err != nil || len(targets) == 0 {
		return err
	}

	doerID := int64(0)
	if view.Doer != nil {
		doerID = view.Doer.ID
	}
	project, err := getProjectIncludingTrash(s, projectID)
	if err != nil {
		return err
	}
	if project == nil && view.Project != nil {
		project = view.Project
	}

	var webhookEvent map[string]interface{}
	pushes := []func(){}
	for userID, target := range targets {
		u, err := user.GetUserByID(s, userID)
		if err != nil {
			if user.IsErrUserDoesNotExist(err) {
				continue
			}
			return err
		}
		if !webhookOwnerActive(u) {
			continue
		}
		if project != nil && project.ID > 0 {
			canRead, err := webhookOwnerCanRead(s, project, u)
			if err != nil || !canRead {
				continue
			}
		}

		// Nobody needs a push or a mail about what they just did themselves.
		if userID != doerID && (target.ntfy || target.email) {
			title, body, link := r.buildMessage(u.Lang(), view, project)
			if target.ntfy {
				if push := r.prepareNtfy(s, u, target.ntfyTopic, title, body, link, view.Task); push != nil {
					pushes = append(pushes, push)
				}
			}
			if target.email {
				if err := notifications.Notify(u, &RoutedNotification{EventName: r.EventName, Title: title, Body: body, URL: link}); err != nil {
					log.Errorf("Could not send routed mail for %s to user %d: %s", r.EventName, userID, err)
				}
			}
		}

		if len(target.webhooks) > 0 && config.WebhooksEnabled.GetBool() {
			if webhookEvent == nil {
				webhookEvent, _, err = reloadEventData(s, cloneEventMap(event), projectID)
				if err != nil {
					return err
				}
			}
			r.dispatchWebhooks(s, u, target.webhooks, webhookEvent, projectID)
		}
	}

	// Pushes store their action tokens in a transaction of their own, so end this one first.
	s.Close()
	for _, push := range pushes {
		push()
	}
	return nil
}

func (r *NotificationRouter) collectTargets(s *xorm.Session, projectID int64, projectIDs []int64, view *routedEventView) (map[int64]*routedTarget, error) {
	rules := []*ProjectNotificationRule{}
	cond := builder.And(builder.In("project_id", projectIDs), builder.Eq{"event": r.EventName})
	if forkTargetedEvents[r.EventName] {
		if view.User == nil || view.User.ID == 0 {
			return nil, nil
		}
		cond = cond.And(builder.Eq{"user_id": view.User.ID})
	}
	if err := s.Where(cond).OrderBy("id ASC").Find(&rules); err != nil {
		return nil, err
	}
	if len(rules) == 0 {
		return nil, nil
	}

	settingsList := []*ProjectNotificationSettings{}
	if err := s.In("project_id", projectIDs).Find(&settingsList); err != nil {
		return nil, err
	}
	type key struct{ user, project int64 }
	settings := make(map[key]*ProjectNotificationSettings, len(settingsList))
	for _, ps := range settingsList {
		settings[key{ps.UserID, ps.ProjectID}] = ps
	}
	// projectIDs is ordered from the project itself to its farthest ancestor,
	// so the first matching project wins for the ntfy topic.
	depth := make(map[int64]int, len(projectIDs))
	for i, id := range projectIDs {
		if _, has := depth[id]; !has {
			depth[id] = i
		}
	}

	targets := map[int64]*routedTarget{}
	topicDepth := map[int64]int{}
	for _, rule := range rules {
		ps := settings[key{rule.UserID, rule.ProjectID}]
		if rule.ProjectID != projectID && (ps == nil || !ps.IncludeChildren) {
			continue
		}
		t, has := targets[rule.UserID]
		if !has {
			t = &routedTarget{}
			targets[rule.UserID] = t
			topicDepth[rule.UserID] = len(projectIDs) + 1
		}
		switch rule.Channel {
		case NotificationChannelNtfy:
			t.ntfy = true
			if ps != nil && ps.NtfyTopic != "" && depth[rule.ProjectID] < topicDepth[rule.UserID] {
				t.ntfyTopic = ps.NtfyTopic
				topicDepth[rule.UserID] = depth[rule.ProjectID]
			}
		case NotificationChannelEmail:
			t.email = true
		case NotificationChannelWebhook:
			if !slices.Contains(t.webhooks, rule.WebhookID) {
				t.webhooks = append(t.webhooks, rule.WebhookID)
			}
		}
	}
	return targets, nil
}

func (r *NotificationRouter) buildMessage(lang string, view *routedEventView, project *Project) (title, body, link string) {
	doerName := ""
	if view.Doer != nil {
		doerName = view.Doer.GetName()
	}
	if doerName == "" {
		doerName = i18n.T(lang, "fork.notify.someone")
	}
	if forkTargetedEvents[r.EventName] {
		body = i18n.T(lang, forkNotifyKeys[r.EventName]) // these texts name nobody
	} else {
		body = i18n.T(lang, forkNotifyKeys[r.EventName], doerName)
	}

	projectTitle := ""
	if project != nil {
		projectTitle = project.Title
	}
	switch {
	case view.Task != nil && view.Task.Title != "":
		title = view.Task.Title
		if projectTitle != "" {
			title = projectTitle + " · " + title
		}
		link = view.Task.GetFrontendURL()
	default:
		title = projectTitle
		if project != nil && project.ID > 0 {
			link = config.ServicePublicURL.GetString() + "projects/" + strconv.FormatInt(project.ID, 10)
		}
	}
	return title, body, link
}

// prepareNtfy returns a function sending the push, or nil when the user has ntfy disabled.
func (r *NotificationRouter) prepareNtfy(s *xorm.Session, u *user.User, topic, title, body, link string, task *Task) func() {
	settings, err := GetNtfySettings(s, u.ID)
	if err != nil {
		log.Errorf("Could not load ntfy settings of user %d: %s", u.ID, err)
		return nil
	}
	if !settings.Enabled {
		return nil
	}
	priority := settings.DefaultPriority
	if forkTargetedEvents[r.EventName] && priority < 4 {
		priority = 4
	}
	return func() {
		var actions []*NtfyAction
		if settings.ActionsEnabled && task != nil {
			actions, err = createNtfyActions(u, r.EventName, task.ID)
			if err != nil {
				// The notification still matters without its buttons.
				log.Errorf("Could not create ntfy actions for %s to user %d: %s", r.EventName, u.ID, err)
				actions = nil
			}
		}
		ctx, cancel := context.WithTimeout(context.Background(), time.Duration(config.WebhooksTimeoutSeconds.GetInt()+5)*time.Second)
		defer cancel()
		err = SendNtfy(ctx, settings, topic, &NtfyMessage{
			Title:    title,
			Message:  body,
			Priority: priority,
			Click:    link,
			Tags:     []string{"vikunja"},
			Actions:  actions,
		})
		if err != nil {
			log.Errorf("Could not send ntfy push for %s to user %d: %s", r.EventName, u.ID, err)
		}
	}
}

func (r *NotificationRouter) dispatchWebhooks(s *xorm.Session, u *user.User, ids []int64, event map[string]interface{}, projectID int64) {
	hooks := []*Webhook{}
	err := s.In("id", ids).
		And("user_id = ?", u.ID).
		And("is_enabled = ?", true).
		Find(&hooks)
	if err != nil {
		log.Errorf("Could not load webhooks for user %d: %s", u.ID, err)
		return
	}
	now := time.Now()
	for _, w := range hooks {
		payload := cloneEventMap(event)
		canRead, err := reloadTaskInEvent(s, payload, w.OwnerID)
		if err != nil {
			log.Errorf("Could not load task for webhook %d: %s", w.ID, err)
			continue
		}
		if !canRead {
			continue
		}
		if _, has := payload["project"]; !has {
			err := attachWebhookProject(s, payload, projectID, w.OwnerID)
			if err != nil && !IsErrProjectDoesNotExist(err) && !IsErrProjectIsInTrash(err) {
				log.Errorf("Could not load project for webhook %d: %s", w.ID, err)
			}
		}
		err = events.Dispatch(&WebhookDeliveryEvent{
			WebhookID: w.ID,
			Payload: &WebhookPayload{
				EventName: r.EventName,
				Time:      now,
				Data:      payload,
			},
		})
		if err != nil {
			log.Errorf("Could not dispatch webhook.delivery for webhook %d: %s", w.ID, err)
		}
	}
}

func cloneEventMap(event map[string]interface{}) map[string]interface{} {
	c := make(map[string]interface{}, len(event)+1)
	for k, v := range event {
		c[k] = v
	}
	return c
}

// RoutedNotification is the e-mail sent for an event routed to the e-mail channel.
// It is not stored in the database: the in-app notification list stays unchanged.
type RoutedNotification struct {
	EventName string
	Title     string
	Body      string
	URL       string
}

// ToMail returns the mail for a routed event
func (n *RoutedNotification) ToMail(lang string) *notifications.Mail {
	mail := notifications.NewMail().
		Subject(n.Title).
		Line(n.Body)
	if n.URL != "" {
		mail.Action(i18n.T(lang, "fork.notify.open"), n.URL)
	}
	return mail.IncludeLinkToSettings(lang)
}

// ToDB returns nil: routed events are mail only
func (n *RoutedNotification) ToDB() interface{} {
	return nil
}

// Name returns the name of the notification
func (n *RoutedNotification) Name() string {
	return "fork.routed." + n.EventName
}
