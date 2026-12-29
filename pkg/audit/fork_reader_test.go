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

package audit_test

import (
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"code.vikunja.io/api/pkg/audit"
	"code.vikunja.io/api/pkg/config"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func initReaderTest(t *testing.T) string {
	t.Helper()
	logfile := filepath.Join(t.TempDir(), "audit.log")
	config.AuditLogfile.Set(logfile)
	require.NoError(t, audit.Init())
	t.Cleanup(func() {
		audit.Close()
		config.AuditLogfile.Set("")
	})
	return logfile
}

func readIDs(t *testing.T, q *audit.Query, limit int) []string {
	t.Helper()
	ids := []string{}
	require.NoError(t, audit.Read(t.Context(), q, func(e *audit.Entry) bool {
		ids = append(ids, e.EventID)
		return len(ids) < limit
	}))
	return ids
}

func TestReadNewestFirstAcrossFilesAndChunks(t *testing.T) {
	logfile := initReaderTest(t)
	// Lines longer than a chunk and a cut line, as a crash would leave it.
	long := strings.Repeat("x", 100*1024)
	for i := range 6 {
		require.NoError(t, audit.WriteAuditEvent(&audit.Entry{
			EventID: strconv.Itoa(i + 10),
			Action:  "task.created",
			Reason:  long,
		}))
	}
	rotated := strings.TrimSuffix(logfile, ".log") + "-20260101T000000.000.log"
	older := strings.TrimSuffix(logfile, ".log") + "-20250101T000000.000.log"
	require.NoError(t, os.WriteFile(rotated, []byte(`{"event_id":"2"}`+"\n"+`{"event_id":"3"}`+"\n"+`{"event_`), 0600))
	require.NoError(t, os.WriteFile(older, []byte(`{"event_id":"1"}`+"\n"), 0600))

	assert.Equal(t, []string{"15", "14", "13", "12", "11", "10", "3", "2", "1"}, readIDs(t, &audit.Query{}, 100))
	assert.Equal(t, []string{"15", "14"}, readIDs(t, &audit.Query{}, 2))
	assert.Equal(t, []string{"10", "3"}, readIDs(t, &audit.Query{Before: "11"}, 2))
	assert.Empty(t, readIDs(t, &audit.Query{Before: "unknown"}, 2))
}

func TestReadFilters(t *testing.T) {
	initReaderTest(t)
	day := time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC)
	for i, e := range []*audit.Entry{
		{Action: audit.ActionLoginSucceeded, Actor: audit.UserActor(1), Source: audit.Source{IP: "10.0.0.1"}},
		{Action: audit.ActionLoginFailed, Actor: audit.UserActor(2), Outcome: audit.OutcomeFailure},
		{Action: audit.ActionTaskCreated, Actor: audit.LinkShareActor(1)},
	} {
		e.EventID = strconv.Itoa(i + 1)
		e.Timestamp = day.AddDate(0, 0, i)
		require.NoError(t, audit.WriteAuditEvent(e))
	}

	assert.Equal(t, []string{"2", "1"}, readIDs(t, &audit.Query{ActionPrefix: "auth."}, 10))
	assert.Equal(t, []string{"1"}, readIDs(t, &audit.Query{ActorUserID: 1}, 10), "a link share with the same id is someone else")
	assert.Equal(t, []string{"2"}, readIDs(t, &audit.Query{Outcome: audit.OutcomeFailure}, 10))
	assert.Equal(t, []string{"1"}, readIDs(t, &audit.Query{Search: "10.0.0"}, 10))
	assert.Equal(t, []string{"3", "2"}, readIDs(t, &audit.Query{From: day.AddDate(0, 0, 1)}, 10))
	assert.Equal(t, []string{"2", "1"}, readIDs(t, &audit.Query{To: day.AddDate(0, 0, 1)}, 10))
}

func TestReadWithoutInit(t *testing.T) {
	audit.Close()
	assert.Empty(t, readIDs(t, &audit.Query{}, 10))
}
