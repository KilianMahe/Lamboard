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
	"bytes"
	"fmt"
	"io"
	"log/slog"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func newTestMemoryLogger(level slog.Level) (*slog.Logger, *memoryStore) {
	store := newMemoryStore(3, 5)
	return slog.New(newMemoryHandler(createHandler(io.Discard, level, "text"), store)), store
}

func messages(entries []*MemoryEntry) []string {
	out := make([]string, 0, len(entries))
	for _, e := range entries {
		out = append(out, e.Message)
	}
	return out
}

func TestMemoryHandlerStillWritesToTheRealOutput(t *testing.T) {
	buf := &bytes.Buffer{}
	store := newMemoryStore(3, 5)
	slog.New(newMemoryHandler(createHandler(buf, slog.LevelInfo, "text"), store)).
		With("component", "mail").
		Info("sent", "to", "someone")

	assert.Contains(t, buf.String(), "msg=sent component=mail to=someone")
	entries, _ := store.read(&MemoryQuery{})
	require.Len(t, entries, 1)
	assert.Equal(t, "mail", entries[0].Component)
	assert.Equal(t, "info", entries[0].Level)
	assert.Equal(t, map[string]string{"to": "someone"}, entries[0].Attributes)
}

func TestMemoryKeepsProblemsWhenOthersOverflow(t *testing.T) {
	logger, store := newTestMemoryLogger(slog.LevelInfo)
	logger.Error("broken")
	for i := range 20 {
		logger.Info(fmt.Sprintf("info %d", i))
	}

	entries, hasMore := store.read(&MemoryQuery{})
	assert.False(t, hasMore)
	assert.Equal(t, []string{"info 19", "info 18", "info 17", "info 16", "info 15", "broken"}, messages(entries))
}

func TestMemoryRespectsTheConfiguredLevel(t *testing.T) {
	logger, store := newTestMemoryLogger(slog.LevelWarn)
	logger.Info("hidden")
	logger.Warn("shown")

	entries, _ := store.read(&MemoryQuery{})
	assert.Equal(t, []string{"shown"}, messages(entries))
}

func TestMemoryFilters(t *testing.T) {
	logger, store := newTestMemoryLogger(slog.LevelDebug)
	logger.Debug("one")
	logger.With("component", "mail").Info("two", "to", "Someone")
	logger.Warn("three")
	logger.Error("four")

	read := func(q *MemoryQuery) []string {
		entries, _ := store.read(q)
		return messages(entries)
	}
	all := &MemoryQuery{MinLevel: slog.LevelDebug}
	assert.Equal(t, []string{"four", "three", "two", "one"}, read(all))
	assert.Equal(t, []string{"four", "three"}, read(&MemoryQuery{MinLevel: slog.LevelWarn}))
	assert.Equal(t, []string{"two"}, read(&MemoryQuery{Component: "mail"}))
	assert.Equal(t, []string{"two"}, read(&MemoryQuery{Search: "sOmeone"}))
	assert.Empty(t, read(&MemoryQuery{From: time.Now().Add(time.Hour)}))
	assert.Empty(t, read(&MemoryQuery{To: time.Now().Add(-time.Hour)}))

	first, hasMore := store.read(&MemoryQuery{MinLevel: slog.LevelDebug, Limit: 2})
	assert.True(t, hasMore)
	assert.Equal(t, []string{"four", "three"}, messages(first))
	second, hasMore := store.read(&MemoryQuery{MinLevel: slog.LevelDebug, Limit: 2, Before: first[1].ID})
	assert.False(t, hasMore)
	assert.Equal(t, []string{"two", "one"}, messages(second))
}

func TestMemoryLeavesOutStatementsAndItsOwnRequests(t *testing.T) {
	logger, store := newTestMemoryLogger(slog.LevelDebug)
	db := logger.With("component", "database")
	db.Info("[SQL] SELECT * FROM users WHERE password = ? [hash]")
	db.Error("database is locked")
	http := logger.With("component", "http")
	http.Info("", "route", "/api/v2/admin/logs", "status", 200)
	http.Warn("", "route", "/api/v2/admin/logs", "status", 422)
	http.Info("", "route", "/api/v2/admin/users", "status", 200)

	entries, _ := store.read(&MemoryQuery{})
	require.Len(t, entries, 3)
	assert.Equal(t, "/api/v2/admin/users", entries[0].Attributes["route"])
	assert.Equal(t, "422", entries[1].Attributes["status"])
	assert.Equal(t, "database is locked", entries[2].Message)
}

func TestMemoryMasksSecrets(t *testing.T) {
	jwt := "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl"
	for in, want := range map[string]string{
		"Authorization: Bearer abcdefghijklmnop1234": "Authorization: Bearer [REDACTED]",
		"got " + jwt: "got [REDACTED]",
		"token tk_0123456789abcdef0123456789abcdef01234567 refused":            "token [REDACTED] refused",
		`Post "https://hooks.example.com/services/T0/B0/xyz": timeout`:         `Post "https://hooks.example.com/[REDACTED]": timeout`,
		"GET https://me:hunter2@ntfy.example.com/topic failed":                 "GET https://ntfy.example.com/[REDACTED] failed",
		"dial postgres://vikunja:hunter2@db:5432":                              "dial postgres://[REDACTED]@db:5432",
		"host=db password=hunter2 dbname=x":                                    "host=db password=[REDACTED] dbname=x",
		`{"password":"hunter2","a":1}`:                                         `{"password":"[REDACTED]","a":1}`,
		"Could not get token: connection refused":                              "Could not get token: connection refused",
		"CORS enabled with origins: http://127.0.0.1:*, http://localhost:123/": "CORS enabled with origins: http://127.0.0.1:*, http://localhost:123/",
		"basic auth failed": "basic auth failed",
	} {
		assert.Equal(t, want, cleanForMemory(in, memoryMaxMessageLength))
	}

	logger, store := newTestMemoryLogger(slog.LevelInfo)
	logger.Info("x", "refresh_token", "short", "auth", "session")
	entries, _ := store.read(&MemoryQuery{})
	assert.Equal(t, map[string]string{"refresh_token": "[REDACTED]", "auth": "session"}, entries[0].Attributes)
}

func TestMemoryCutsLongMessages(t *testing.T) {
	got := cleanForMemory(strings.Repeat("é", 5000), 101)
	assert.Equal(t, strings.Repeat("é", 50)+"…", got)
}

func TestMemoryEntryString(t *testing.T) {
	e := &MemoryEntry{
		Time:       time.Date(2026, 12, 29, 10, 0, 0, 0, time.UTC),
		Level:      "error",
		Component:  "server",
		Message:    "one\ntwo",
		Attributes: map[string]string{"b": "2", "a": "1"},
	}
	assert.Equal(t, `2026-12-29T10:00:00.000Z ERROR [server] one\ntwo a=1 b=2`, e.String())
}

func TestDisabledLoggersAreNotKept(t *testing.T) {
	_, kept := makeLogHandler(true, "off", "x", "INFO", "text").(*memoryHandler)
	assert.False(t, kept)
	_, kept = makeLogHandler(false, "stdout", "x", "INFO", "text").(*memoryHandler)
	assert.False(t, kept)
	_, kept = makeLogHandler(true, "stdout", "x", "INFO", "text").(*memoryHandler)
	assert.True(t, kept)
}
