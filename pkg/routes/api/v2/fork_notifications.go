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

package apiv2

import (
	"context"
	"errors"
	"net/http"
	"time"

	"code.vikunja.io/api/pkg/db"
	"code.vikunja.io/api/pkg/i18n"
	"code.vikunja.io/api/pkg/models"
	"code.vikunja.io/api/pkg/user"

	"github.com/danielgtaylor/huma/v2"
)

// Fork routes: ntfy settings and per-project notification rules.

type routableEventsBody struct {
	Body []string
}

// RegisterForkNotificationRoutes wires the fork's ntfy and notification-rule routes.
func RegisterForkNotificationRoutes(api huma.API) {
	tags := []string{"notification-rules"}

	Register(api, huma.Operation{
		OperationID: "user-ntfy-read",
		Summary:     "Get the current user's ntfy settings",
		Description: "Returns the ntfy server, topic and priority of the authenticated user. Defaults are returned when nothing was saved yet. The access token is never returned; has_token tells whether one is stored.",
		Method:      http.MethodGet,
		Path:        "/user/settings/ntfy",
		Tags:        tags,
	}, userNtfyRead)

	Register(api, huma.Operation{
		OperationID: "user-ntfy-update",
		Summary:     "Save the current user's ntfy settings",
		Description: "Replaces the ntfy settings. An empty token keeps the stored one; set clear_token to remove it. A topic is required while enabled.",
		Method:      http.MethodPut,
		Path:        "/user/settings/ntfy",
		Tags:        tags,
	}, userNtfyUpdate)

	Register(api, huma.Operation{
		OperationID:   "user-ntfy-test",
		Summary:       "Send a test push",
		Description:   "Publishes a test message with the stored ntfy settings, even if they are disabled. Fails with 422 when no topic is configured and 502 when the ntfy server refuses the message.",
		Method:        http.MethodPost,
		Path:          "/user/settings/ntfy/test",
		DefaultStatus: http.StatusNoContent,
		Tags:          tags,
	}, userNtfyTest)

	Register(api, huma.Operation{
		OperationID:   "ntfy-actions-run",
		Summary:       "Run a notification button",
		Description:   "Called by the buttons of an ntfy notification. The token is the only credential: it completes or postpones one task on behalf of the notified user, works once and expires after 24 hours. Repeating a successful request does nothing and succeeds. Returns 404 for any token that can't be used, without saying why.",
		Method:        http.MethodPost,
		Path:          "/ntfy-actions",
		DefaultStatus: http.StatusNoContent,
		Tags:          tags,
		// Public, see unauthenticatedAPIPaths.
		Security: []map[string][]string{},
	}, ntfyActionRun)

	Register(api, huma.Operation{
		OperationID: "notification-rules-events",
		Summary:     "List the events a notification rule can use",
		Method:      http.MethodGet,
		Path:        "/notification-rules/events",
		Tags:        tags,
	}, notificationRuleEvents)

	Register(api, huma.Operation{
		OperationID: "project-notification-rules-read",
		Summary:     "Get your notification rules for a project",
		Description: "Returns the authenticated user's own event × channel rules for the project. Rules are personal; other users' rules are never visible. Needs read access to the project.",
		Method:      http.MethodGet,
		Path:        "/projects/{project}/notification-rules",
		Tags:        tags,
	}, projectNotificationRulesRead)

	Register(api, huma.Operation{
		OperationID: "project-notification-rules-update",
		Summary:     "Replace your notification rules for a project",
		Description: "Replaces all of the authenticated user's rules for the project. A webhook rule must reference one of the user's own webhooks (Settings › Notifications). Needs read access to the project.",
		Method:      http.MethodPut,
		Path:        "/projects/{project}/notification-rules",
		Tags:        tags,
	}, projectNotificationRulesUpdate)
}

func init() { AddRouteRegistrar(RegisterForkNotificationRoutes) }

func userNtfyRead(ctx context.Context, _ *struct{}) (*singleBody[models.NtfySettings], error) {
	a, err := authFromCtx(ctx)
	if err != nil {
		return nil, err
	}
	u, err := user.GetFromAuth(a)
	if err != nil {
		return nil, translateDomainError(err)
	}
	s := db.NewSession()
	defer s.Close()
	settings, err := models.GetNtfySettings(s, u.ID)
	if err != nil {
		return nil, translateDomainError(err)
	}
	settings.Mask()
	return &singleBody[models.NtfySettings]{Body: settings}, nil
}

func userNtfyUpdate(ctx context.Context, in *struct {
	Body models.NtfySettings
}) (*singleBody[models.NtfySettings], error) {
	a, err := authFromCtx(ctx)
	if err != nil {
		return nil, err
	}
	u, err := user.GetFromAuth(a)
	if err != nil {
		return nil, translateDomainError(err)
	}
	s := db.NewSession()
	defer s.Close()
	settings, err := models.SaveNtfySettings(s, u.ID, &in.Body)
	if err != nil {
		_ = s.Rollback()
		return nil, translateDomainError(err)
	}
	if err := s.Commit(); err != nil {
		return nil, translateDomainError(err)
	}
	settings.Mask()
	return &singleBody[models.NtfySettings]{Body: settings}, nil
}

func userNtfyTest(ctx context.Context, _ *struct{}) (*emptyBody, error) {
	a, err := authFromCtx(ctx)
	if err != nil {
		return nil, err
	}
	u, err := user.GetFromAuth(a)
	if err != nil {
		return nil, translateDomainError(err)
	}
	s := db.NewSession()
	settings, err := models.GetNtfySettings(s, u.ID)
	s.Close()
	if err != nil {
		return nil, translateDomainError(err)
	}
	if settings.Topic == "" {
		return nil, huma.Error422UnprocessableEntity("no ntfy topic configured")
	}
	lang := u.Lang()
	sendCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	err = models.SendNtfy(sendCtx, settings, "", &models.NtfyMessage{
		Title:   i18n.T(lang, "fork.notify.test_title"),
		Message: i18n.T(lang, "fork.notify.test_body"),
		Tags:    []string{"white_check_mark"},
	})
	if err != nil {
		return nil, huma.Error502BadGateway("the ntfy server did not accept the message: " + err.Error())
	}
	return &emptyBody{}, nil
}

func ntfyActionRun(ctx context.Context, in *struct {
	Body struct {
		Token string `json:"token" minLength:"1" maxLength:"100" doc:"The token from the notification button."`
	}
}) (*emptyBody, error) {
	err := models.RunNtfyAction(ctx, in.Body.Token)
	if errors.Is(err, models.ErrNtfyActionInvalid) {
		return nil, huma.Error404NotFound(err.Error())
	}
	if err != nil {
		return nil, translateDomainError(err)
	}
	return &emptyBody{}, nil
}

func notificationRuleEvents(_ context.Context, _ *struct{}) (*routableEventsBody, error) {
	return &routableEventsBody{Body: models.GetRoutableNotificationEvents()}, nil
}

func projectNotificationRulesRead(ctx context.Context, in *struct {
	ProjectID int64 `path:"project"`
}) (*singleBody[models.ProjectNotificationSettings], error) {
	a, err := authFromCtx(ctx)
	if err != nil {
		return nil, err
	}
	s := db.NewSession()
	defer s.Close()
	settings, err := models.GetProjectNotificationSettings(s, a, in.ProjectID)
	if err != nil {
		return nil, translateDomainError(err)
	}
	return &singleBody[models.ProjectNotificationSettings]{Body: settings}, nil
}

func projectNotificationRulesUpdate(ctx context.Context, in *struct {
	ProjectID int64 `path:"project"`
	Body      models.ProjectNotificationSettings
}) (*singleBody[models.ProjectNotificationSettings], error) {
	a, err := authFromCtx(ctx)
	if err != nil {
		return nil, err
	}
	s := db.NewSession()
	defer s.Close()
	settings, err := models.ReplaceProjectNotificationSettings(s, a, in.ProjectID, &in.Body)
	if err != nil {
		_ = s.Rollback()
		return nil, translateDomainError(err)
	}
	if err := s.Commit(); err != nil {
		return nil, translateDomainError(err)
	}
	return &singleBody[models.ProjectNotificationSettings]{Body: settings}, nil
}
