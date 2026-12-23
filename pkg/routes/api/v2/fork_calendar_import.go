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
	"time"

	"code.vikunja.io/api/pkg/db"
	"code.vikunja.io/api/pkg/models"
	"code.vikunja.io/api/pkg/user"

	"github.com/danielgtaylor/huma/v2"
)

// Fork routes: import of external iCal calendars (e.g. Google Calendar) into projects.

type calendarSourcesBody struct {
	Body []*models.CalendarSource
}

// RegisterForkCalendarImportRoutes wires the calendar import routes.
func RegisterForkCalendarImportRoutes(api huma.API) {
	tags := []string{"calendar-import"}

	Register(api, huma.Operation{
		OperationID: "calendar-sources-list",
		Summary:     "List your imported calendars",
		Description: "Returns the iCal calendars the authenticated user imports into projects, with the outcome of their last synchronisation. Addresses are never returned; url_hint shows their host.",
		Method:      http.MethodGet,
		Path:        "/user/settings/calendar-sources",
		Tags:        tags,
	}, calendarSourcesList)

	Register(api, huma.Operation{
		OperationID:   "calendar-sources-create",
		Summary:       "Import a calendar into a project",
		Description:   "Adds an iCal address (https or webcal, e.g. the secret address of a Google Calendar) whose events become tasks of the project. Needs write access to the project. Events are synchronised one way every 15 minutes: future events are imported, recurring events within 30 days; changed events update their task and removed events send it to the trash. The first synchronisation runs right away.",
		Method:        http.MethodPost,
		Path:          "/user/settings/calendar-sources",
		DefaultStatus: http.StatusCreated,
		Tags:          tags,
	}, calendarSourcesCreate)

	Register(api, huma.Operation{
		OperationID: "calendar-sources-update",
		Summary:     "Change an imported calendar",
		Description: "Replaces the title, project and enabled flag. An empty url keeps the stored address.",
		Method:      http.MethodPut,
		Path:        "/user/settings/calendar-sources/{source}",
		Tags:        tags,
	}, calendarSourcesUpdate)

	Register(api, huma.Operation{
		OperationID:   "calendar-sources-delete",
		Summary:       "Stop importing a calendar",
		Description:   "Removes the calendar. Tasks already imported stay in their project.",
		Method:        http.MethodDelete,
		Path:          "/user/settings/calendar-sources/{source}",
		DefaultStatus: http.StatusNoContent,
		Tags:          tags,
	}, calendarSourcesDelete)

	Register(api, huma.Operation{
		OperationID:   "calendar-sources-sync",
		Summary:       "Synchronise a calendar now",
		Description:   "Fetches the calendar and applies it to its project right away, even if it is disabled. Returns the calendar with the outcome; a failed fetch is reported in last_error, not as an error status.",
		Method:        http.MethodPost,
		Path:          "/user/settings/calendar-sources/{source}/sync",
		DefaultStatus: http.StatusOK,
		Tags:          tags,
	}, calendarSourcesSync)
}

func init() { AddRouteRegistrar(RegisterForkCalendarImportRoutes) }

func calendarUser(ctx context.Context) (*user.User, error) {
	a, err := authFromCtx(ctx)
	if err != nil {
		return nil, err
	}
	u, err := user.GetFromAuth(a)
	if err != nil {
		return nil, translateDomainError(err)
	}
	return u, nil
}

func calendarSourcesList(ctx context.Context, _ *struct{}) (*calendarSourcesBody, error) {
	u, err := calendarUser(ctx)
	if err != nil {
		return nil, err
	}
	s := db.NewSession()
	defer s.Close()
	sources, err := models.ListCalendarSources(s, u.ID)
	if err != nil {
		return nil, translateDomainError(err)
	}
	return &calendarSourcesBody{Body: sources}, nil
}

func saveCalendarSource(ctx context.Context, id int64, in *models.CalendarSource) (*models.CalendarSource, error) {
	u, err := calendarUser(ctx)
	if err != nil {
		return nil, err
	}
	s := db.NewSession()
	defer s.Close()
	source, err := models.SaveCalendarSource(s, u, id, in)
	if err != nil {
		_ = s.Rollback()
		return nil, translateDomainError(err)
	}
	if err := s.Commit(); err != nil {
		return nil, translateDomainError(err)
	}
	return source, nil
}

// syncedCalendarSource runs a synchronisation; its failure is stored on the source.
func syncedCalendarSource(ctx context.Context, id int64) (*models.CalendarSource, error) {
	syncCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Minute)
	defer cancel()
	source, err := models.SyncCalendarSource(syncCtx, id)
	if source == nil {
		return nil, translateDomainError(err)
	}
	source.Mask()
	return source, nil
}

func calendarSourcesCreate(ctx context.Context, in *struct {
	Body models.CalendarSource
}) (*singleBody[models.CalendarSource], error) {
	source, err := saveCalendarSource(ctx, 0, &in.Body)
	if err != nil {
		return nil, err
	}
	if source.Enabled {
		if source, err = syncedCalendarSource(ctx, source.ID); err != nil {
			return nil, err
		}
	} else {
		source.Mask()
	}
	return &singleBody[models.CalendarSource]{Body: source}, nil
}

func calendarSourcesUpdate(ctx context.Context, in *struct {
	SourceID int64 `path:"source"`
	Body     models.CalendarSource
}) (*singleBody[models.CalendarSource], error) {
	source, err := saveCalendarSource(ctx, in.SourceID, &in.Body)
	if err != nil {
		return nil, err
	}
	source.Mask()
	return &singleBody[models.CalendarSource]{Body: source}, nil
}

func calendarSourcesDelete(ctx context.Context, in *struct {
	SourceID int64 `path:"source"`
}) (*emptyBody, error) {
	u, err := calendarUser(ctx)
	if err != nil {
		return nil, err
	}
	s := db.NewSession()
	defer s.Close()
	if err := models.DeleteCalendarSource(s, u.ID, in.SourceID); err != nil {
		_ = s.Rollback()
		return nil, translateDomainError(err)
	}
	if err := s.Commit(); err != nil {
		return nil, translateDomainError(err)
	}
	return &emptyBody{}, nil
}

func calendarSourcesSync(ctx context.Context, in *struct {
	SourceID int64 `path:"source"`
}) (*singleBody[models.CalendarSource], error) {
	u, err := calendarUser(ctx)
	if err != nil {
		return nil, err
	}
	s := db.NewSession()
	_, err = models.GetOwnCalendarSource(s, u.ID, in.SourceID)
	s.Close()
	if err != nil {
		return nil, translateDomainError(err)
	}
	source, err := syncedCalendarSource(ctx, in.SourceID)
	if err != nil {
		return nil, err
	}
	return &singleBody[models.CalendarSource]{Body: source}, nil
}
