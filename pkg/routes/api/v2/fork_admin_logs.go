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
	"encoding/json"
	"net/http"
	"strconv"
	"time"

	"code.vikunja.io/api/pkg/audit"
	"code.vikunja.io/api/pkg/config"
	"code.vikunja.io/api/pkg/db"
	"code.vikunja.io/api/pkg/forkfeatures"
	"code.vikunja.io/api/pkg/license"
	"code.vikunja.io/api/pkg/log"
	"code.vikunja.io/api/pkg/user"

	"github.com/danielgtaylor/huma/v2"
)

// Fork routes: server logs and audit log in the admin panel.

const auditDownloadMaxEntries = 50000

var serverStartedAt = time.Now()

type serverLogPage struct {
	Items     []*log.MemoryEntry `json:"items" doc:"The matching records, newest first."`
	Next      string             `json:"next" doc:"Pass it as before to get the next page. Empty on the last page."`
	StartedAt time.Time          `json:"started_at" doc:"When this server process started. Nothing older is kept."`
}

// auditLogEntry spells out audit.Entry: its nested types would otherwise take generic schema names.
type auditLogEntry struct {
	ID         string         `json:"id" doc:"The unique id of the event."`
	Time       time.Time      `json:"time" doc:"When the event happened."`
	Action     string         `json:"action" doc:"What happened, e.g. auth.login.failed."`
	Outcome    string         `json:"outcome" enum:"success,failure" doc:"Whether the action succeeded."`
	Reason     string         `json:"reason,omitempty" doc:"Why the action failed."`
	ActorType  string         `json:"actor_type" doc:"Who did it: user, link_share or system."`
	ActorID    int64          `json:"actor_id,omitempty" doc:"The id of the user or link share."`
	ActorName  string         `json:"actor_name,omitempty" doc:"The current username of the actor. Empty when the account is gone."`
	TargetType string         `json:"target_type,omitempty" doc:"What it was done to: task, project, user, team or api_token."`
	TargetID   int64          `json:"target_id,omitempty" doc:"The id of the target."`
	TargetName string         `json:"target_name,omitempty" doc:"The current username when the target is a user."`
	IP         string         `json:"ip,omitempty" doc:"The address the request came from."`
	UserAgent  string         `json:"user_agent,omitempty" doc:"The browser or app which sent the request."`
	Metadata   map[string]any `json:"metadata,omitempty" doc:"Further ids which depend on the action."`
}

type auditLogPage struct {
	Enabled bool             `json:"enabled" doc:"Whether this server writes an audit log (audit.enabled). Without it the list is always empty."`
	Items   []*auditLogEntry `json:"items" doc:"The matching events, newest first."`
	Next    string           `json:"next" doc:"Pass it as before to get the next page. Empty on the last page."`
}

type logDownload struct {
	ContentType        string `header:"Content-Type"`
	ContentDisposition string `header:"Content-Disposition"`
	Body               []byte
}

// RegisterForkAdminLogRoutes wires the log routes. gateV2AdminRoutes restricts them to instance admins.
func RegisterForkAdminLogRoutes(api huma.API) {
	tags := []string{"admin"}

	Register(api, huma.Operation{
		OperationID: "admin-logs-list",
		Summary:     "List server logs (admin)",
		Description: "Returns the last log records of this server process, newest first. They are kept in memory: the list starts over when the server restarts, and holds up to 1000 warnings and errors plus 4000 other records. Loggers which are turned off are not included, nor are SQL statements. Secrets and the path of web addresses are masked. Restricted to instance admins; other callers get a 404.",
		Method:      http.MethodGet,
		Path:        "/admin/logs",
		Tags:        tags,
	}, adminLogsList)

	Register(api, huma.Operation{
		OperationID: "admin-logs-download",
		Summary:     "Download server logs (admin)",
		Description: "Returns every matching record as a text file, one per line, newest first. Same filters and limits as the list.",
		Method:      http.MethodGet,
		Path:        "/admin/logs/download",
		Tags:        tags,
		Responses:   fileResponses(api, "text/plain"),
	}, adminLogsDownload)

	Register(api, huma.Operation{
		OperationID: "admin-audit-logs-list",
		Summary:     "List audit log events (admin)",
		Description: "Returns who did what, newest first: logins, permissions, and data created or deleted. Reads the audit log file and its rotated files; needs audit.enabled. Restricted to instance admins; other callers get a 404.",
		Method:      http.MethodGet,
		Path:        "/admin/logs/audit",
		Tags:        tags,
	}, adminAuditLogsList)

	Register(api, huma.Operation{
		OperationID: "admin-audit-logs-download",
		Summary:     "Download audit log events (admin)",
		Description: "Returns the matching events as JSON lines, in the format of the audit log file, newest first. Stops after 50000 events.",
		Method:      http.MethodGet,
		Path:        "/admin/logs/audit/download",
		Tags:        tags,
		Responses:   fileResponses(api, "application/x-ndjson"),
	}, adminAuditLogsDownload)
}

func init() { AddRouteRegistrar(RegisterForkAdminLogRoutes) }

func fileResponses(api huma.API, contentType string) map[string]*huma.Response {
	return map[string]*huma.Response{
		"default": defaultErrorResponse(api),
		"200": {
			Description: "The file.",
			Content: map[string]*huma.MediaType{
				contentType: {Schema: &huma.Schema{Type: huma.TypeString, Format: "binary"}},
			},
		},
	}
}

func logPageSize(perPage int) int {
	maxItems := config.ServiceMaxItemsPerPage.GetInt()
	if perPage <= 0 || perPage > maxItems {
		return maxItems
	}
	return perPage
}

// Huma does not bind query params from shared structs reliably, hence the repeated fields below.

func serverLogQuery(level, component, q string, from, to time.Time) *log.MemoryQuery {
	return &log.MemoryQuery{
		MinLevel:  log.LevelFromName(level),
		Component: component,
		Search:    q,
		From:      from,
		To:        to,
	}
}

func adminLogsList(_ context.Context, in *struct {
	Level     string    `query:"level" enum:"debug,info,warning,error" doc:"Only records of this level or a more severe one."`
	Component string    `query:"component" enum:"server,http,database,events,mail" doc:"Only records of this logger."`
	Q         string    `query:"q" doc:"Only records containing this text."`
	From      time.Time `query:"from" doc:"Only records written at or after this time."`
	To        time.Time `query:"to" doc:"Only records written at or before this time."`
	Before    int64     `query:"before" minimum:"0" doc:"The next value of the previous page."`
	PerPage   int       `query:"per_page" minimum:"1" doc:"Records per page, capped at service.maxitemsperpage."`
}) (*singleBody[serverLogPage], error) {
	query := serverLogQuery(in.Level, in.Component, in.Q, in.From, in.To)
	query.Before = in.Before
	query.Limit = logPageSize(in.PerPage)

	items, hasMore := log.ReadMemory(query)
	page := &serverLogPage{
		Items:     items,
		StartedAt: serverStartedAt,
	}
	if hasMore {
		page.Next = strconv.FormatInt(items[len(items)-1].ID, 10)
	}
	return &singleBody[serverLogPage]{Body: page}, nil
}

func adminLogsDownload(_ context.Context, in *struct {
	Level     string    `query:"level" enum:"debug,info,warning,error" doc:"Only records of this level or a more severe one."`
	Component string    `query:"component" enum:"server,http,database,events,mail" doc:"Only records of this logger."`
	Q         string    `query:"q" doc:"Only records containing this text."`
	From      time.Time `query:"from" doc:"Only records written at or after this time."`
	To        time.Time `query:"to" doc:"Only records written at or before this time."`
}) (*logDownload, error) {
	items, _ := log.ReadMemory(serverLogQuery(in.Level, in.Component, in.Q, in.From, in.To))
	body := []byte{}
	for _, e := range items {
		body = append(body, e.String()...)
		body = append(body, '\n')
	}
	return newLogDownload("text/plain; charset=utf-8", "lamboard-logs.txt", body), nil
}

func newLogDownload(contentType, filename string, body []byte) *logDownload {
	return &logDownload{
		ContentType:        contentType,
		ContentDisposition: `attachment; filename="` + filename + `"`,
		Body:               body,
	}
}

func auditLogEnabled() bool {
	return config.AuditEnabled.GetBool() && forkfeatures.IsEnabled(license.FeatureAuditLogs)
}

func auditLogQuery(category, outcome, q string, userID int64, from, to time.Time) *audit.Query {
	query := &audit.Query{
		ActorUserID: userID,
		Outcome:     outcome,
		Search:      q,
		From:        from,
		To:          to,
	}
	if category != "" {
		query.ActionPrefix = category + "."
	}
	return query
}

func adminAuditLogsList(ctx context.Context, in *struct {
	Category string    `query:"category" enum:"auth,user,bot,task,project,team,admin" doc:"Only actions starting with this word."`
	UserID   int64     `query:"user_id" minimum:"0" doc:"Only actions of this user."`
	Outcome  string    `query:"outcome" enum:"success,failure" doc:"Only actions with this outcome."`
	Q        string    `query:"q" doc:"Only events whose action, reason, address, browser or request id contains this text."`
	From     time.Time `query:"from" doc:"Only events at or after this time."`
	To       time.Time `query:"to" doc:"Only events at or before this time."`
	Before   string    `query:"before" doc:"The next value of the previous page."`
	PerPage  int       `query:"per_page" minimum:"1" doc:"Events per page, capped at service.maxitemsperpage."`
}) (*singleBody[auditLogPage], error) {
	page := &auditLogPage{
		Enabled: auditLogEnabled(),
		Items:   []*auditLogEntry{},
	}
	if !page.Enabled {
		return &singleBody[auditLogPage]{Body: page}, nil
	}

	query := auditLogQuery(in.Category, in.Outcome, in.Q, in.UserID, in.From, in.To)
	query.Before = in.Before
	limit := logPageSize(in.PerPage)
	err := audit.Read(ctx, query, func(e *audit.Entry) bool {
		if len(page.Items) == limit {
			page.Next = page.Items[limit-1].ID
			return false
		}
		page.Items = append(page.Items, newAuditLogEntry(e))
		return true
	})
	if err != nil {
		return nil, translateDomainError(err)
	}
	if err := addAuditLogNames(page.Items); err != nil {
		return nil, translateDomainError(err)
	}
	return &singleBody[auditLogPage]{Body: page}, nil
}

func newAuditLogEntry(e *audit.Entry) *auditLogEntry {
	return &auditLogEntry{
		ID:         e.EventID,
		Time:       e.Timestamp,
		Action:     e.Action,
		Outcome:    e.Outcome,
		Reason:     e.Reason,
		ActorType:  string(e.Actor.Type),
		ActorID:    e.Actor.ID,
		TargetType: string(e.Target.Type),
		TargetID:   e.Target.ID,
		IP:         e.Source.IP,
		UserAgent:  e.Source.UserAgent,
		Metadata:   e.Metadata,
	}
}

// The file only holds ids, so that deleting an account also removes its name from here.
func addAuditLogNames(items []*auditLogEntry) error {
	ids := []int64{}
	for _, item := range items {
		if item.ActorType == "user" {
			ids = append(ids, item.ActorID)
		}
		if item.TargetType == "user" {
			ids = append(ids, item.TargetID)
		}
	}
	if len(ids) == 0 {
		return nil
	}

	s := db.NewSession()
	defer s.Close()
	users, err := user.GetUsersByIDs(s, ids)
	if err != nil {
		return err
	}
	for _, item := range items {
		if u, ok := users[item.ActorID]; ok && item.ActorType == "user" {
			item.ActorName = u.Username
		}
		if u, ok := users[item.TargetID]; ok && item.TargetType == "user" {
			item.TargetName = u.Username
		}
	}
	return nil
}

func adminAuditLogsDownload(ctx context.Context, in *struct {
	Category string    `query:"category" enum:"auth,user,bot,task,project,team,admin" doc:"Only actions starting with this word."`
	UserID   int64     `query:"user_id" minimum:"0" doc:"Only actions of this user."`
	Outcome  string    `query:"outcome" enum:"success,failure" doc:"Only actions with this outcome."`
	Q        string    `query:"q" doc:"Only events whose action, reason, address, browser or request id contains this text."`
	From     time.Time `query:"from" doc:"Only events at or after this time."`
	To       time.Time `query:"to" doc:"Only events at or before this time."`
}) (*logDownload, error) {
	body := []byte{}
	if auditLogEnabled() {
		count := 0
		var marshalErr error
		err := audit.Read(ctx, auditLogQuery(in.Category, in.Outcome, in.Q, in.UserID, in.From, in.To), func(e *audit.Entry) bool {
			var line []byte
			if line, marshalErr = json.Marshal(e); marshalErr != nil {
				return false
			}
			body = append(append(body, line...), '\n')
			count++
			return count < auditDownloadMaxEntries
		})
		if err == nil {
			err = marshalErr
		}
		if err != nil {
			return nil, translateDomainError(err)
		}
	}
	return newLogDownload("application/x-ndjson", "lamboard-audit.jsonl", body), nil
}
