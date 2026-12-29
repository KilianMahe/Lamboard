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

// Fork routes: estimated duration of tasks.

type taskEstimatesBody struct {
	Body []*models.TaskEstimate
}

// RegisterForkTaskEstimatesRoutes wires the task estimate routes.
func RegisterForkTaskEstimatesRoutes(api huma.API) {
	tags := []string{"task-estimates"}

	Register(api, huma.Operation{
		OperationID: "task-estimates-list",
		Summary:     "List task estimates",
		Description: "Returns, without pagination, the estimates of every task you can read which is open or was done in the last 7 days. Tasks without an estimate are not listed.",
		Method:      http.MethodGet,
		Path:        "/task-estimates",
		Tags:        tags,
	}, taskEstimatesList)

	Register(api, huma.Operation{
		OperationID: "task-estimates-read",
		Summary:     "Get the estimate of a task",
		Description: "Returns 0 minutes for a task without an estimate.",
		Method:      http.MethodGet,
		Path:        "/tasks/{task}/estimate",
		Tags:        tags,
	}, taskEstimatesRead)

	Register(api, huma.Operation{
		OperationID: "task-estimates-update",
		Summary:     "Change the estimate of a task",
		Description: "The estimate is shared by everyone who sees the task. 0 minutes removes it. Needs write access to the task. Does not change the task itself or its updated date.",
		Method:      http.MethodPut,
		Path:        "/tasks/{task}/estimate",
		Tags:        tags,
	}, taskEstimatesUpdate)
}

func init() { AddRouteRegistrar(RegisterForkTaskEstimatesRoutes) }

func taskEstimatesList(ctx context.Context, _ *struct{}) (*taskEstimatesBody, error) {
	a, err := authFromCtx(ctx)
	if err != nil {
		return nil, err
	}
	s := db.NewSession()
	defer s.Close()
	estimates, err := models.ListTaskEstimates(s, a)
	if err != nil {
		return nil, translateDomainError(err)
	}
	return &taskEstimatesBody{Body: estimates}, nil
}

func taskEstimatesRead(ctx context.Context, in *struct {
	TaskID int64 `path:"task"`
}) (*singleBody[models.TaskEstimate], error) {
	a, err := authFromCtx(ctx)
	if err != nil {
		return nil, err
	}
	s := db.NewSession()
	defer s.Close()
	estimate, err := models.GetTaskEstimate(s, a, in.TaskID)
	if err != nil {
		return nil, translateDomainError(err)
	}
	return &singleBody[models.TaskEstimate]{Body: estimate}, nil
}

func taskEstimatesUpdate(ctx context.Context, in *struct {
	TaskID int64 `path:"task"`
	Body   models.TaskEstimate
}) (*singleBody[models.TaskEstimate], error) {
	a, err := authFromCtx(ctx)
	if err != nil {
		return nil, err
	}
	s := db.NewSession()
	defer s.Close()
	estimate, err := models.SaveTaskEstimate(s, a, in.TaskID, in.Body.Minutes)
	if err != nil {
		_ = s.Rollback()
		return nil, translateDomainError(err)
	}
	if err := s.Commit(); err != nil {
		return nil, translateDomainError(err)
	}
	return &singleBody[models.TaskEstimate]{Body: estimate}, nil
}
