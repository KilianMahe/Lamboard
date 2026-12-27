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

package routes

import (
	"bytes"
	"io"
	"net/http"

	"code.vikunja.io/api/pkg/utils"

	"github.com/labstack/echo/v5"
)

// AutoPatch decodes the patch itself, so the check in the v2 JSON format would only see text already replaced by U+FFFD.
func rejectInvalidUTF8Patch() echo.MiddlewareFunc {
	return func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c *echo.Context) error {
			req := c.Request()
			if req.Method != http.MethodPatch {
				return next(c)
			}
			body, err := io.ReadAll(req.Body)
			if err != nil {
				if echo.StatusCode(err) != 0 {
					return err
				}
				return echo.ErrBadRequest.Wrap(err)
			}
			if err := utils.CheckUTF8(body); err != nil {
				return echo.NewHTTPError(http.StatusBadRequest, err.Error()).Wrap(err)
			}
			req.Body = io.NopCloser(bytes.NewReader(body))
			return next(c)
		}
	}
}
