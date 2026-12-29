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

package log

import (
	"cmp"
	"context"
	"log/slog"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"
)

// Fork: the last log records are kept in memory for the "Logs" page of the admin panel.
//
// Only what the configuration already writes somewhere is kept: a logger set to "off" stays off here too.
// Records are lost on restart, the configured output (docker logs, files) stays the full history.

const (
	// Warnings and errors have their own room, so that a flood of requests cannot push them out.
	memoryMaxProblems = 1000
	memoryMaxOthers   = 4000

	memoryMaxMessageLength   = 4096
	memoryMaxAttributeLength = 1024

	componentHTTP     = "http"
	componentDatabase = "database"
	// ComponentServer names the records of the standard logger, which carry no component.
	ComponentServer = "server"

	// The page polls these routes; keeping its own requests would fill the list with noise.
	adminLogsRoutePrefix = "/api/v2/admin/logs"
)

// MemoryEntry is one log record as shown in the admin panel. Secrets are masked before it is stored.
type MemoryEntry struct {
	ID         int64             `json:"id" readOnly:"true" doc:"Increases with every record. Starts over when the server restarts."`
	Time       time.Time         `json:"time" readOnly:"true" doc:"When the record was written."`
	Level      string            `json:"level" readOnly:"true" enum:"debug,info,warning,error" doc:"The severity of the record."`
	Component  string            `json:"component" readOnly:"true" doc:"The logger which wrote the record: server, http, database, events or mail."`
	Message    string            `json:"message" readOnly:"true" doc:"The message, empty for http requests. Secrets are masked."`
	Attributes map[string]string `json:"attributes,omitempty" readOnly:"true" doc:"The other fields of the record, such as the method, route and status of an http request. Secrets are masked."`
}

// MemoryQuery filters the kept records. Zero values do not filter.
type MemoryQuery struct {
	MinLevel  slog.Level
	Component string
	Search    string
	From      time.Time
	To        time.Time
	// Before only returns records with a lower ID.
	Before int64
	// Limit 0 returns everything.
	Limit int
}

type memoryStore struct {
	mu       sync.RWMutex
	lastID   int64
	problems memoryRing
	others   memoryRing
}

type memoryRing struct {
	max     int
	next    int
	entries []*MemoryEntry
}

func (r *memoryRing) add(e *MemoryEntry) {
	if len(r.entries) < r.max {
		r.entries = append(r.entries, e)
		return
	}
	r.entries[r.next] = e
	r.next = (r.next + 1) % r.max
}

func newMemoryStore(maxProblems, maxOthers int) *memoryStore {
	return &memoryStore{
		problems: memoryRing{max: maxProblems},
		others:   memoryRing{max: maxOthers},
	}
}

var memory = newMemoryStore(memoryMaxProblems, memoryMaxOthers)

func (m *memoryStore) add(e *MemoryEntry, level slog.Level) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.lastID++
	e.ID = m.lastID
	if level >= slog.LevelWarn {
		m.problems.add(e)
		return
	}
	m.others.add(e)
}

func (m *memoryStore) read(q *MemoryQuery) (entries []*MemoryEntry, hasMore bool) {
	m.mu.RLock()
	// Stored entries are never changed, so only the pointers need the lock.
	all := slices.Concat(m.problems.entries, m.others.entries)
	m.mu.RUnlock()

	slices.SortFunc(all, func(a, b *MemoryEntry) int { return cmp.Compare(b.ID, a.ID) })

	search := strings.ToLower(q.Search)
	entries = []*MemoryEntry{}
	for _, e := range all {
		if !q.matches(e, search) {
			continue
		}
		if q.Limit > 0 && len(entries) == q.Limit {
			return entries, true
		}
		entries = append(entries, e)
	}
	return entries, false
}

func (q *MemoryQuery) matches(e *MemoryEntry, search string) bool {
	switch {
	case q.Before > 0 && e.ID >= q.Before,
		q.Component != "" && e.Component != q.Component,
		!q.From.IsZero() && e.Time.Before(q.From),
		!q.To.IsZero() && e.Time.After(q.To),
		LevelFromName(e.Level) < q.MinLevel:
		return false
	}
	return search == "" || e.contains(search)
}

func (e *MemoryEntry) contains(search string) bool {
	if strings.Contains(strings.ToLower(e.Message), search) {
		return true
	}
	for _, v := range e.Attributes {
		if strings.Contains(strings.ToLower(v), search) {
			return true
		}
	}
	return false
}

// String formats the entry as one line of a text file.
func (e *MemoryEntry) String() string {
	var b strings.Builder
	b.WriteString(e.Time.UTC().Format("2006-01-02T15:04:05.000Z"))
	b.WriteString(" " + strings.ToUpper(e.Level) + " [" + e.Component + "]")
	if e.Message != "" {
		b.WriteString(" " + singleLine(e.Message))
	}
	keys := make([]string, 0, len(e.Attributes))
	for k := range e.Attributes {
		keys = append(keys, k)
	}
	slices.Sort(keys)
	for _, k := range keys {
		b.WriteString(" " + k + "=" + singleLine(e.Attributes[k]))
	}
	return b.String()
}

func singleLine(s string) string {
	return strings.NewReplacer("\r", `\r`, "\n", `\n`).Replace(s)
}

// ReadMemory returns the kept records, newest first, and whether more of them match.
func ReadMemory(q *MemoryQuery) (entries []*MemoryEntry, hasMore bool) {
	return memory.read(q)
}

// LevelFromName is the reverse of the level names used in MemoryEntry.
func LevelFromName(name string) slog.Level {
	switch name {
	case "error":
		return slog.LevelError
	case "warning":
		return slog.LevelWarn
	case "info":
		return slog.LevelInfo
	default:
		return slog.LevelDebug
	}
}

func levelName(level slog.Level) string {
	switch {
	case level >= slog.LevelError:
		return "error"
	case level >= slog.LevelWarn:
		return "warning"
	case level >= slog.LevelInfo:
		return "info"
	default:
		return "debug"
	}
}

// memoryHandler copies every record to the memory store, then hands it to the real handler.
type memoryHandler struct {
	slog.Handler
	store     *memoryStore
	component string
}

func newMemoryHandler(next slog.Handler, store *memoryStore) slog.Handler {
	return &memoryHandler{
		Handler:   next,
		store:     store,
		component: ComponentServer,
	}
}

func (h *memoryHandler) Handle(ctx context.Context, r slog.Record) error {
	h.keep(&r)
	return h.Handler.Handle(ctx, r)
}

func (h *memoryHandler) WithAttrs(attrs []slog.Attr) slog.Handler {
	c := *h
	c.Handler = h.Handler.WithAttrs(attrs)
	for _, a := range attrs {
		if a.Key == "component" {
			c.component = a.Value.String()
		}
	}
	return &c
}

func (h *memoryHandler) WithGroup(name string) slog.Handler {
	c := *h
	c.Handler = h.Handler.WithGroup(name)
	return &c
}

func (h *memoryHandler) keep(r *slog.Record) {
	// SQL statements are logged with their arguments, password hashes included.
	if h.component == componentDatabase && r.Level < slog.LevelWarn {
		return
	}

	e := &MemoryEntry{
		Time:      r.Time,
		Level:     levelName(r.Level),
		Component: h.component,
		Message:   cleanForMemory(r.Message, memoryMaxMessageLength),
	}
	if r.NumAttrs() > 0 {
		e.Attributes = make(map[string]string, r.NumAttrs())
		r.Attrs(func(a slog.Attr) bool {
			value := a.Value.Resolve().String()
			if isSensitiveAttribute(a.Key) {
				value = redacted
			}
			e.Attributes[a.Key] = cleanForMemory(value, memoryMaxAttributeLength)
			return true
		})
	}
	if h.component == componentHTTP && r.Level < slog.LevelWarn &&
		strings.HasPrefix(e.Attributes["route"], adminLogsRoutePrefix) {
		return
	}
	h.store.add(e, r.Level)
}

// "auth" is left out on purpose: http records use it for the kind of login, not for a credential.
func isSensitiveAttribute(key string) bool {
	key = strings.ToLower(key)
	for _, part := range []string{"cookie", "token", "secret", "password", "authorization"} {
		if strings.Contains(key, part) {
			return true
		}
	}
	return false
}

var memoryRedactions = []struct {
	pattern     *regexp.Regexp
	replacement string
}{
	// Webhook, ntfy and calendar addresses are secrets by themselves: only the host is kept.
	{regexp.MustCompile(`(?i)\b(https?://)(?:[^\s/"'@]*@)?([^\s/"'?#]+)[/?#][^\s"']+`), "${1}${2}/" + redacted},
	// user:password@host in connection strings
	{regexp.MustCompile(`://[^\s/@"']+@`), "://" + redacted + "@"},
	{regexp.MustCompile(`(?i)\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{16,}`), "${1} " + redacted},
	{regexp.MustCompile(`\beyJ[\w-]+\.[\w-]+\.[\w-]+`), redacted},
	{regexp.MustCompile(`\b[a-z]{2}_[A-Za-z0-9]{20,}`), redacted},
	// key=value and "key":"value". Not "key: value", which would eat the reason in "could not get token: timeout".
	{regexp.MustCompile(`(?i)((?:password|passwd|secret|token|api_?key)(?:=["']?|["']\s*:\s*["']))[^\s"'&,;]+`), "${1}" + redacted},
}

func cleanForMemory(s string, maxLength int) string {
	// Cut generously first, so that a huge message does not go through every pattern.
	cut := len(s) > maxLength
	if len(s) > 2*maxLength {
		s = s[:2*maxLength]
	}
	for _, r := range memoryRedactions {
		s = r.pattern.ReplaceAllString(s, r.replacement)
	}
	if len(s) > maxLength {
		s = s[:maxLength]
	}
	s = strings.ToValidUTF8(s, "")
	if cut {
		s += "…"
	}
	return s
}
