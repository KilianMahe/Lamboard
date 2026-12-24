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

	"github.com/danielgtaylor/huma/v2"
)

// Fork routes: personal display choices per project (calendar tab, overview).

type projectPreferencesBody struct {
	Body []*models.ProjectPreferences
}

// RegisterForkProjectPreferencesRoutes wires the project preference routes.
func RegisterForkProjectPreferencesRoutes(api huma.API) {
	tags := []string{"project-preferences"}

	Register(api, huma.Operation{
		OperationID: "project-preferences-list",
		Summary:     "List your project display choices",
		Description: "Returns the projects for which the authenticated user hid the calendar tab or left the project out of the overview. Projects not listed use the defaults.",
		Method:      http.MethodGet,
		Path:        "/user/settings/project-preferences",
		Tags:        tags,
	}, projectPreferencesList)

	Register(api, huma.Operation{
		OperationID: "project-preferences-update",
		Summary:     "Change your display choices for a project",
		Description: "Stores whether the calendar tab of the project is shown and whether the project appears on the overview (home page). The choices are personal. Needs read access to the project.",
		Method:      http.MethodPut,
		Path:        "/projects/{project}/preferences",
		Tags:        tags,
	}, projectPreferencesUpdate)
}

func init() { AddRouteRegistrar(RegisterForkProjectPreferencesRoutes) }

func projectPreferencesList(ctx context.Context, _ *struct{}) (*projectPreferencesBody, error) {
	u, err := calendarUser(ctx)
	if err != nil {
		return nil, err
	}
	s := db.NewSession()
	defer s.Close()
	prefs, err := models.ListProjectPreferences(s, u.ID)
	if err != nil {
		return nil, translateDomainError(err)
	}
	return &projectPreferencesBody{Body: prefs}, nil
}

func projectPreferencesUpdate(ctx context.Context, in *struct {
	ProjectID int64 `path:"project"`
	Body      models.ProjectPreferences
}) (*singleBody[models.ProjectPreferences], error) {
	a, err := authFromCtx(ctx)
	if err != nil {
		return nil, err
	}
	s := db.NewSession()
	defer s.Close()
	prefs, err := models.SaveProjectPreferences(s, a, in.ProjectID, &in.Body)
	if err != nil {
		_ = s.Rollback()
		return nil, translateDomainError(err)
	}
	if err := s.Commit(); err != nil {
		return nil, translateDomainError(err)
	}
	return &singleBody[models.ProjectPreferences]{Body: prefs}, nil
}
