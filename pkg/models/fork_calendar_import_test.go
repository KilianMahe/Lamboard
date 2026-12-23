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

package models

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"code.vikunja.io/api/pkg/db"
	"code.vikunja.io/api/pkg/user"

	ics "github.com/arran4/golang-ical"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func parseTestCalendar(t *testing.T, events ...string) *ics.Calendar {
	t.Helper()
	body := "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//test//EN\r\n" +
		strings.ReplaceAll(strings.Join(events, ""), "\n", "\r\n") + "END:VCALENDAR\r\n"
	cal, err := ics.ParseCalendar(strings.NewReader(body))
	require.NoError(t, err)
	return cal
}

func vevent(lines ...string) string {
	return "BEGIN:VEVENT\n" + strings.Join(lines, "\n") + "\nEND:VEVENT\n"
}

func titlesOf(events []importedEvent) []string {
	out := make([]string, len(events))
	for i, e := range events {
		out[i] = e.Title + "@" + e.Start.UTC().Format("01-02T15:04")
	}
	return out
}

func TestForkExpandCalendar(t *testing.T) {
	now := time.Date(2026, 12, 23, 12, 0, 0, 0, time.UTC)
	paris, err := time.LoadLocation("Europe/Paris")
	require.NoError(t, err)

	t.Run("keeps future and ongoing single events only", func(t *testing.T) {
		cal := parseTestCalendar(t,
			vevent("UID:past", "SUMMARY:Past", "DTSTART:20261222T090000Z", "DTEND:20261222T100000Z"),
			vevent("UID:ongoing", "SUMMARY:Ongoing", "DTSTART:20261223T110000Z", "DTEND:20261223T130000Z"),
			vevent("UID:future", "SUMMARY:Future", "DTSTART:20270315T090000Z", "DURATION:PT2H"),
			vevent("UID:cancelled", "SUMMARY:Cancelled", "STATUS:CANCELLED", "DTSTART:20261224T090000Z"),
		)
		events, err := expandCalendar(cal, now, time.UTC, "Untitled")
		require.NoError(t, err)
		assert.Equal(t, []string{"Future@03-15T09:00", "Ongoing@12-23T11:00"}, titlesOf(events))
		assert.Equal(t, time.Date(2027, 3, 15, 11, 0, 0, 0, time.UTC), events[0].End.UTC())
	})

	t.Run("all-day events end on their last day", func(t *testing.T) {
		cal := parseTestCalendar(t,
			vevent("UID:holiday", "SUMMARY:Vacances", "DTSTART;VALUE=DATE:20261228", "DTEND;VALUE=DATE:20261231"),
		)
		events, err := expandCalendar(cal, now, paris, "Untitled")
		require.NoError(t, err)
		require.Len(t, events, 1)
		assert.True(t, events[0].AllDay)
		assert.Equal(t, time.Date(2026, 12, 28, 0, 0, 0, 0, paris), events[0].Start)
		assert.Equal(t, time.Date(2026, 12, 30, 23, 59, 0, 0, paris), events[0].End)
	})

	t.Run("expands recurrences within 30 days with exceptions and moved occurrences", func(t *testing.T) {
		cal := parseTestCalendar(t,
			vevent("UID:weekly", "SUMMARY:Sport", "DTSTART;TZID=Europe/Paris:20261201T180000",
				"DTEND;TZID=Europe/Paris:20261201T190000", "RRULE:FREQ=WEEKLY;BYDAY=TU",
				"EXDATE;TZID=Europe/Paris:20261229T180000"),
			vevent("UID:weekly", "SUMMARY:Sport (salle B)", "RECURRENCE-ID;TZID=Europe/Paris:20270105T180000",
				"DTSTART;TZID=Europe/Paris:20270106T180000", "DTEND;TZID=Europe/Paris:20270106T190000"),
			vevent("UID:weekly", "SUMMARY:Sport", "RECURRENCE-ID;TZID=Europe/Paris:20270112T180000", "STATUS:CANCELLED",
				"DTSTART;TZID=Europe/Paris:20270112T180000"),
		)
		events, err := expandCalendar(cal, now, time.UTC, "Untitled")
		require.NoError(t, err)
		// 29 Dec excluded, 5 Jan moved to the 6th, 12 Jan cancelled; 26 Jan is past the 30-day horizon.
		assert.Equal(t, []string{"Sport (salle B)@01-06T17:00", "Sport@01-19T17:00"}, titlesOf(events))
		keys := map[string]bool{}
		for _, e := range events {
			keys[e.Key] = true
		}
		assert.Len(t, keys, 2, "every occurrence has its own key")
	})

	t.Run("escapes the description and adds the location", func(t *testing.T) {
		cal := parseTestCalendar(t,
			vevent("UID:desc", "DTSTART:20261224T090000Z", `DESCRIPTION:Bring <b>cake</b>\nand coffee`, "LOCATION:Salle 2"),
		)
		events, err := expandCalendar(cal, now, time.UTC, "Untitled")
		require.NoError(t, err)
		require.Len(t, events, 1)
		assert.Equal(t, "Untitled", events[0].Title)
		assert.Equal(t, "<p>Bring &lt;b&gt;cake&lt;/b&gt;<br>and coffee</p><p>📍 Salle 2</p>", events[0].Description)
	})
}

func TestForkNormalizeCalendarURL(t *testing.T) {
	got, err := normalizeCalendarURL(" webcal://calendar.google.com/calendar/ical/x/private-y/basic.ics ")
	require.NoError(t, err)
	assert.Equal(t, "https://calendar.google.com/calendar/ical/x/private-y/basic.ics", got)
	for _, bad := range []string{"", "ftp://example.com/a.ics", "file:///etc/passwd", "https://"} {
		_, err := normalizeCalendarURL(bad)
		require.Error(t, err, bad)
	}
}

func TestForkFetchCalendarFeedHidesAddress(t *testing.T) {
	srv := httptest.NewServer(http.NotFoundHandler())
	address := srv.URL + "/private-secret/basic.ics"
	previousClient := calendarFetchClient
	calendarFetchClient = func() *http.Client { return srv.Client() }
	defer func() { calendarFetchClient = previousClient }()
	srv.Close() // nothing listens anymore: the request itself fails

	_, err := fetchCalendarFeed(context.Background(), address)
	require.Error(t, err)
	assert.NotContains(t, err.Error(), "private-secret")
}

func TestForkSyncCalendarSource(t *testing.T) {
	db.LoadAndAssertFixtures(t)

	var feed atomic.Value
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/calendar")
		_, _ = w.Write([]byte(feed.Load().(string)))
	}))
	defer srv.Close()
	previousClient := calendarFetchClient
	calendarFetchClient = func() *http.Client { return srv.Client() }
	defer func() { calendarFetchClient = previousClient }()

	setFeed := func(events ...string) {
		feed.Store("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n" + strings.ReplaceAll(strings.Join(events, ""), "\n", "\r\n") + "END:VCALENDAR\r\n")
	}
	future := time.Now().Add(48 * time.Hour).UTC().Format("20060102T150405Z")
	later := time.Now().Add(72 * time.Hour).UTC().Format("20060102T150405Z")

	s := db.NewSession()
	source, err := SaveCalendarSource(s, &user.User{ID: 1}, 0, &CalendarSource{Title: "Google", ProjectID: 1, URL: srv.URL + "/basic.ics", Enabled: true})
	require.NoError(t, err)
	require.NoError(t, s.Commit())
	s.Close()

	importedTasks := func() map[string]*Task {
		s := db.NewSession()
		defer s.Close()
		rows := []*CalendarImportedEvent{}
		require.NoError(t, s.Where("source_id = ?", source.ID).Find(&rows))
		out := map[string]*Task{}
		for _, row := range rows {
			task := &Task{}
			has, err := s.Unscoped().ID(row.TaskID).Get(task)
			require.NoError(t, err)
			require.True(t, has)
			out[task.Title] = task
		}
		return out
	}

	setFeed(
		vevent("UID:a", "SUMMARY:Réunion", "DTSTART:"+future, "DTEND:"+later),
		vevent("UID:b", "SUMMARY:Dentiste", "DTSTART:"+later),
	)
	synced, err := SyncCalendarSource(context.Background(), source.ID)
	require.NoError(t, err)
	assert.Equal(t, []int{2, 0, 0}, []int{synced.LastCreated, synced.LastUpdated, synced.LastRemoved})
	assert.Empty(t, synced.LastError)
	tasks := importedTasks()
	require.Contains(t, tasks, "Réunion")
	assert.Equal(t, int64(1), tasks["Réunion"].ProjectID)
	assert.Equal(t, future, tasks["Réunion"].StartDate.UTC().Format("20060102T150405Z"))
	assert.Equal(t, later, tasks["Réunion"].EndDate.UTC().Format("20060102T150405Z"))
	dentistID := tasks["Dentiste"].ID

	t.Run("an unchanged feed changes nothing", func(t *testing.T) {
		synced, err := SyncCalendarSource(context.Background(), source.ID)
		require.NoError(t, err)
		assert.Equal(t, []int{0, 0, 0}, []int{synced.LastCreated, synced.LastUpdated, synced.LastRemoved})
	})

	t.Run("changes are applied and removed events go to the trash", func(t *testing.T) {
		setFeed(vevent("UID:a", "SUMMARY:Réunion d'équipe", "DTSTART:"+future, "DTEND:"+later))
		synced, err := SyncCalendarSource(context.Background(), source.ID)
		require.NoError(t, err)
		assert.Equal(t, []int{0, 1, 1}, []int{synced.LastCreated, synced.LastUpdated, synced.LastRemoved})

		s := db.NewSession()
		defer s.Close()
		_, err = GetTaskByIDSimple(s, dentistID)
		require.True(t, IsErrTaskDoesNotExist(err), "the removed event's task is in the trash")
		trashed := &Task{}
		has, err := s.Unscoped().ID(dentistID).Get(trashed)
		require.NoError(t, err)
		require.True(t, has)
		assert.False(t, trashed.DeletedAt.IsZero())
		assert.Contains(t, importedTasks(), "Réunion d'équipe")
	})

	t.Run("a fetch error is stored on the calendar", func(t *testing.T) {
		feed.Store("not a calendar")
		synced, err := SyncCalendarSource(context.Background(), source.ID)
		require.Error(t, err)
		assert.NotEmpty(t, synced.LastError)
		assert.True(t, synced.Enabled)
	})

	t.Run("only the owner sees and deletes the calendar", func(t *testing.T) {
		s := db.NewSession()
		defer s.Close()
		other, err := ListCalendarSources(s, 2)
		require.NoError(t, err)
		assert.Empty(t, other)
		require.Error(t, DeleteCalendarSource(s, 2, source.ID))
		mine, err := ListCalendarSources(s, 1)
		require.NoError(t, err)
		require.Len(t, mine, 1)
		assert.Empty(t, mine[0].URL)
		assert.Equal(t, "127.0.0.1", strings.Split(mine[0].URLHint, ":")[0])
	})

	t.Run("needs write access to the project", func(t *testing.T) {
		s := db.NewSession()
		defer s.Close()
		_, err := SaveCalendarSource(s, &user.User{ID: 1}, 0, &CalendarSource{Title: "X", ProjectID: 2, URL: "https://example.com/a.ics"})
		require.Error(t, err)
	})
}
