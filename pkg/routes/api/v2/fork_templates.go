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
	"net/http"

	"code.vikunja.io/api/pkg/db"
	"code.vikunja.io/api/pkg/models"
	"code.vikunja.io/api/pkg/web"

	"github.com/danielgtaylor/huma/v2"
	"xorm.io/xorm"
)

// Fork routes: task and project templates.

type templatesBody struct {
	Body []*models.Template
}

// RegisterForkTemplatesRoutes wires the template routes.
func RegisterForkTemplatesRoutes(api huma.API) {
	tags := []string{"templates"}

	Register(api, huma.Operation{
		OperationID: "templates-list",
		Summary:     "List templates",
		Description: "Returns your own templates, without pagination and without their tasks and views. Templates are never shared.",
		Method:      http.MethodGet,
		Path:        "/templates",
		Tags:        tags,
	}, templatesList)

	Register(api, huma.Operation{
		OperationID: "templates-read",
		Summary:     "Get a template",
		Description: "Returns one of your templates with its tasks and views. The templates of other users answer 404.",
		Method:      http.MethodGet,
		Path:        "/templates/{template}",
		Tags:        tags,
	}, templatesRead)

	Register(api, huma.Operation{
		OperationID: "templates-create",
		Summary:     "Create a template from a task or project",
		Description: "Copies a task with its subtasks, or a project with its views, buckets and tasks. You need read access to it. Dates are kept as a number of days after the earliest one, and done tasks start over as not done. Assignees, comments, attachments, shares and sub-projects are not part of a template.",
		Method:      http.MethodPost,
		Path:        "/templates",
		Tags:        tags,
	}, templatesCreate)

	Register(api, huma.Operation{
		OperationID: "templates-update",
		Summary:     "Change a template",
		Description: "Replaces the name, description, color and tasks of a template. The kind and the views cannot be changed. What was already created from the template stays as it is.",
		Method:      http.MethodPut,
		Path:        "/templates/{template}",
		Tags:        tags,
	}, templatesUpdate)

	Register(api, huma.Operation{
		OperationID: "templates-delete",
		Summary:     "Delete a template",
		Description: "What was created from the template stays.",
		Method:      http.MethodDelete,
		Path:        "/templates/{template}",
		Tags:        tags,
	}, templatesDelete)

	Register(api, huma.Operation{
		OperationID:   "templates-replace",
		Summary:       "Replace a template with a task or project",
		Description:   "Throws away the content of the template and copies the task or project instead, like when creating a template. The source must be of the template's kind.",
		Method:        http.MethodPost,
		Path:          "/templates/{template}/replace",
		Tags:          tags,
		DefaultStatus: http.StatusOK,
	}, templatesReplace)

	Register(api, huma.Operation{
		OperationID: "templates-use",
		Summary:     "Create a task or project from a template",
		Description: "Needs write access to the project the task is created in, or to the parent of the created project.",
		Method:      http.MethodPost,
		Path:        "/templates/{template}/use",
		Tags:        tags,
	}, templatesUse)
}

func init() { AddRouteRegistrar(RegisterForkTemplatesRoutes) }

// inTemplateSession commits what run did, or rolls it back when it failed.
func inTemplateSession[T any](ctx context.Context, run func(s *xorm.Session, a web.Auth) (*T, error)) (*singleBody[T], error) {
	a, err := authFromCtx(ctx)
	if err != nil {
		return nil, err
	}
	s := db.NewSession()
	defer s.Close()
	result, err := run(s, a)
	if err != nil {
		_ = s.Rollback()
		return nil, translateDomainError(err)
	}
	if err := s.Commit(); err != nil {
		return nil, translateDomainError(err)
	}
	return &singleBody[T]{Body: result}, nil
}

func templatesList(ctx context.Context, _ *struct{}) (*templatesBody, error) {
	a, err := authFromCtx(ctx)
	if err != nil {
		return nil, err
	}
	s := db.NewSession()
	defer s.Close()
	templates, err := models.ListTemplates(s, a)
	if err != nil {
		return nil, translateDomainError(err)
	}
	return &templatesBody{Body: templates}, nil
}

func templatesRead(ctx context.Context, in *struct {
	TemplateID int64 `path:"template"`
}) (*singleBody[models.Template], error) {
	return inTemplateSession(ctx, func(s *xorm.Session, a web.Auth) (*models.Template, error) {
		return models.GetTemplate(s, a, in.TemplateID)
	})
}

func templatesCreate(ctx context.Context, in *struct {
	Body models.TemplateSource
}) (*singleBody[models.Template], error) {
	return inTemplateSession(ctx, func(s *xorm.Session, a web.Auth) (*models.Template, error) {
		return models.CreateTemplate(s, a, &in.Body)
	})
}

func templatesUpdate(ctx context.Context, in *struct {
	TemplateID int64 `path:"template"`
	Body       models.Template
}) (*singleBody[models.Template], error) {
	return inTemplateSession(ctx, func(s *xorm.Session, a web.Auth) (*models.Template, error) {
		return models.UpdateTemplate(s, a, in.TemplateID, &in.Body)
	})
}

func templatesDelete(ctx context.Context, in *struct {
	TemplateID int64 `path:"template"`
}) (*emptyBody, error) {
	if _, err := inTemplateSession(ctx, func(s *xorm.Session, a web.Auth) (*emptyBody, error) {
		return nil, models.DeleteTemplate(s, a, in.TemplateID)
	}); err != nil {
		return nil, err
	}
	return &emptyBody{}, nil
}

func templatesReplace(ctx context.Context, in *struct {
	TemplateID int64 `path:"template"`
	Body       models.TemplateSource
}) (*singleBody[models.Template], error) {
	return inTemplateSession(ctx, func(s *xorm.Session, a web.Auth) (*models.Template, error) {
		return models.ReplaceTemplate(s, a, in.TemplateID, &in.Body)
	})
}

func templatesUse(ctx context.Context, in *struct {
	TemplateID int64 `path:"template"`
	Body       models.TemplateUse
}) (*singleBody[models.TemplateResult], error) {
	return inTemplateSession(ctx, func(s *xorm.Session, a web.Auth) (*models.TemplateResult, error) {
		return models.UseTemplate(s, a, in.TemplateID, &in.Body)
	})
}
