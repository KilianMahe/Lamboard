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
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"html"
	"io"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"sync"
	"time"

	"code.vikunja.io/api/pkg/config"
	"code.vikunja.io/api/pkg/cron"
	"code.vikunja.io/api/pkg/db"
	"code.vikunja.io/api/pkg/i18n"
	"code.vikunja.io/api/pkg/log"
	"code.vikunja.io/api/pkg/user"
	"code.vikunja.io/api/pkg/utils"
	"code.vikunja.io/api/pkg/version"

	ics "github.com/arran4/golang-ical"
	"github.com/teambition/rrule-go"
	"xorm.io/xorm"
)

// Fork feature: one-way import of external calendars (for example the secret iCal
// address of a Google Calendar) into a project. Each event becomes a task; changed
// events update their task and removed events send it to the trash. Nothing is
// ever written back to the calendar.

const (
	calendarImportSchedule      = "*/15 * * * *"
	calendarImportHorizon       = 30 * 24 * time.Hour // recurring events: occurrences within 30 days
	calendarImportMaxFeedSize   = 10 << 20
	calendarImportMaxEvents     = 5000
	calendarImportFetchTimeout  = 30 * time.Second
	calendarImportMaxErrorChars = 500
)

// CalendarSource is an external iCal feed imported into a project.
type CalendarSource struct {
	ID        int64  `xorm:"bigint autoincr not null unique pk" json:"id" readOnly:"true"`
	UserID    int64  `xorm:"bigint not null INDEX" json:"-"`
	ProjectID int64  `xorm:"bigint not null INDEX" json:"project_id" doc:"The project events are imported into. Needs write access."`
	Title     string `xorm:"varchar(250) not null" json:"title" maxLength:"250" doc:"A name for the calendar, e.g. Personal."`
	URL       string `xorm:"text not null 'url'" json:"url,omitempty" maxLength:"2000" doc:"The iCal address (https or webcal), e.g. the secret address of a Google Calendar. Write-only: never returned; send an empty value to keep the stored one."`
	URLHint   string `xorm:"-" json:"url_hint" readOnly:"true" doc:"The host of the stored address, to recognise it without revealing the secret part."`
	Enabled   bool   `xorm:"not null default true" json:"enabled" doc:"Whether the calendar is synchronised every 15 minutes."`

	LastSyncedAt time.Time `xorm:"datetime null" json:"last_synced_at,omitzero" readOnly:"true" doc:"When the last synchronisation ran."`
	LastError    string    `xorm:"text null" json:"last_error" readOnly:"true" doc:"Why the last synchronisation failed; empty when it succeeded."`
	LastCreated  int       `xorm:"int not null default 0" json:"last_created" readOnly:"true" doc:"Tasks created by the last synchronisation."`
	LastUpdated  int       `xorm:"int not null default 0" json:"last_updated" readOnly:"true" doc:"Tasks updated by the last synchronisation."`
	LastRemoved  int       `xorm:"int not null default 0" json:"last_removed" readOnly:"true" doc:"Tasks sent to the trash by the last synchronisation."`

	Created time.Time `xorm:"created not null" json:"created" readOnly:"true"`
	Updated time.Time `xorm:"updated not null" json:"updated" readOnly:"true"`
}

// TableName holds the table name for calendar sources.
func (*CalendarSource) TableName() string { return "fork_calendar_sources" }

// CalendarImportedEvent links one event occurrence of a source to the task created for it.
type CalendarImportedEvent struct {
	ID       int64  `xorm:"bigint autoincr not null unique pk"`
	SourceID int64  `xorm:"bigint not null unique(fork_cie_source_event)"`
	EventKey string `xorm:"varchar(64) not null unique(fork_cie_source_event)"`
	TaskID   int64  `xorm:"bigint not null INDEX"`
	// The task is only touched again when the event changed, so local edits survive until then.
	ContentHash     string    `xorm:"varchar(64) not null"`
	OccurrenceStart time.Time `xorm:"datetime not null"`
	OccurrenceEnd   time.Time `xorm:"datetime not null"`
}

// TableName holds the table name for imported events.
func (*CalendarImportedEvent) TableName() string { return "fork_calendar_imported_events" }

// ErrCalendarSourceDoesNotExist is returned when a source is missing or belongs to someone else.
var ErrCalendarSourceDoesNotExist = ErrGenericForbidden{}

// Mask hides the secret address.
func (c *CalendarSource) Mask() {
	c.URLHint = ""
	if u, err := url.Parse(c.URL); err == nil {
		c.URLHint = u.Host
	}
	c.URL = ""
}

// ListCalendarSources returns the user's calendars, masked.
func ListCalendarSources(s *xorm.Session, userID int64) ([]*CalendarSource, error) {
	sources := []*CalendarSource{}
	if err := s.Where("user_id = ?", userID).OrderBy("id").Find(&sources); err != nil {
		return nil, err
	}
	for _, c := range sources {
		c.Mask()
	}
	return sources, nil
}

// GetOwnCalendarSource returns one of the user's calendars, or ErrCalendarSourceDoesNotExist.
func GetOwnCalendarSource(s *xorm.Session, userID, id int64) (*CalendarSource, error) {
	source := &CalendarSource{}
	has, err := s.Where("id = ? AND user_id = ?", id, userID).Get(source)
	if err != nil {
		return nil, err
	}
	if !has {
		return nil, ErrCalendarSourceDoesNotExist
	}
	return source, nil
}

// normalizeCalendarURL accepts http, https and webcal (read as https).
func normalizeCalendarURL(raw string) (string, error) {
	raw = strings.TrimSpace(raw)
	if lower := strings.ToLower(raw); strings.HasPrefix(lower, "webcal://") {
		raw = "https://" + raw[len("webcal://"):]
	}
	u, err := url.Parse(raw)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" || len(raw) > 2000 {
		return "", InvalidFieldError([]string{"url"})
	}
	return raw, nil
}

func checkCalendarTargetProject(s *xorm.Session, a *user.User, projectID int64) error {
	project, err := GetProjectSimpleByID(s, projectID)
	if err != nil {
		return err
	}
	if project.IsArchived {
		return ErrProjectIsArchived{ProjectID: projectID}
	}
	can, err := project.CanWrite(s, a)
	if err != nil {
		return err
	}
	if !can {
		return ErrGenericForbidden{}
	}
	return nil
}

// SaveCalendarSource creates (id 0) or updates one of the user's calendars.
// An empty url keeps the stored one.
func SaveCalendarSource(s *xorm.Session, u *user.User, id int64, in *CalendarSource) (*CalendarSource, error) {
	in.Title = strings.TrimSpace(in.Title)
	if in.Title == "" || len(in.Title) > 250 {
		return nil, InvalidFieldError([]string{"title"})
	}
	if err := checkCalendarTargetProject(s, u, in.ProjectID); err != nil {
		return nil, err
	}

	source := &CalendarSource{UserID: u.ID}
	if id != 0 {
		existing, err := GetOwnCalendarSource(s, u.ID, id)
		if err != nil {
			return nil, err
		}
		source = existing
	}
	switch {
	case in.URL != "":
		normalized, err := normalizeCalendarURL(in.URL)
		if err != nil {
			return nil, err
		}
		source.URL = normalized
	case source.ID == 0:
		return nil, InvalidFieldError([]string{"url"})
	}
	source.Title = in.Title
	source.ProjectID = in.ProjectID
	source.Enabled = in.Enabled

	var err error
	if source.ID == 0 {
		_, err = s.Insert(source)
	} else {
		_, err = s.ID(source.ID).Cols("title", "url", "project_id", "enabled").Update(source)
	}
	if err != nil {
		return nil, err
	}
	return source, nil
}

// DeleteCalendarSource removes a calendar. Its tasks stay where they are.
func DeleteCalendarSource(s *xorm.Session, userID, id int64) error {
	if _, err := GetOwnCalendarSource(s, userID, id); err != nil {
		return err
	}
	if _, err := s.Where("source_id = ?", id).Delete(&CalendarImportedEvent{}); err != nil {
		return err
	}
	_, err := s.ID(id).Delete(&CalendarSource{})
	return err
}

// deleteCalendarSourcesOfUser is part of the account deletion.
func deleteCalendarSourcesOfUser(s *xorm.Session, userID int64) error {
	ids := []int64{}
	if err := s.Table("fork_calendar_sources").Where("user_id = ?", userID).Cols("id").Find(&ids); err != nil {
		return err
	}
	if len(ids) > 0 {
		if _, err := s.In("source_id", ids).Delete(&CalendarImportedEvent{}); err != nil {
			return err
		}
	}
	_, err := s.Where("user_id = ?", userID).Delete(&CalendarSource{})
	return err
}

// ----- Fetching and expanding the feed -----

// calendarFetchClient is replaced in tests, which serve feeds from loopback.
var calendarFetchClient = func() *http.Client {
	client := utils.NewSSRFSafeHTTPClient()
	client.Timeout = calendarImportFetchTimeout
	return client
}

// withoutCalendarURL drops the address net/http puts in its errors: its path is the secret
// part, and the error ends up in the logs and in last_error.
func withoutCalendarURL(err error) error {
	var urlErr *url.Error
	if errors.As(err, &urlErr) {
		return fmt.Errorf("could not fetch the calendar: %w", urlErr.Err)
	}
	return err
}

func fetchCalendarFeed(ctx context.Context, address string) (*ics.Calendar, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return nil, withoutCalendarURL(err)
	}
	req.Header.Set("User-Agent", "Vikunja/"+version.Version)
	req.Header.Set("Accept", "text/calendar")
	res, err := calendarFetchClient().Do(req) // #nosec G704 -- user-configured calendar address, SSRF-safe client
	if err != nil {
		return nil, withoutCalendarURL(err)
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("the calendar server answered with status %d", res.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(res.Body, calendarImportMaxFeedSize+1))
	if err != nil {
		return nil, err
	}
	if len(body) > calendarImportMaxFeedSize {
		return nil, fmt.Errorf("the calendar is larger than %d MB", calendarImportMaxFeedSize>>20)
	}
	cal, err := ics.ParseCalendar(strings.NewReader(string(body)))
	if err != nil {
		return nil, fmt.Errorf("this address does not return an iCal calendar: %w", err)
	}
	return cal, nil
}

// importedEvent is one occurrence the project should contain.
type importedEvent struct {
	Key         string
	Title       string
	Description string
	Start       time.Time
	End         time.Time
	AllDay      bool
}

func (e *importedEvent) hash() string {
	sum := sha256.Sum256([]byte(strings.Join([]string{
		e.Title, e.Description, e.Start.UTC().Format(time.RFC3339), e.End.UTC().Format(time.RFC3339),
	}, "\x00")))
	return hex.EncodeToString(sum[:])
}

func calendarEventKey(uid, occurrence string) string {
	sum := sha256.Sum256([]byte(uid + "\x00" + occurrence))
	return hex.EncodeToString(sum[:])
}

func occurrenceID(t time.Time) string { return t.UTC().Format("20060102T150405Z") }

// parseICalTime reads a DATE or DATE-TIME value (UTC, TZID or floating).
func parseICalTime(value string, params map[string][]string, loc *time.Location) (t time.Time, allDay bool, err error) {
	value = strings.TrimSpace(value)
	if vt := params["VALUE"]; (len(vt) > 0 && strings.EqualFold(vt[0], "DATE")) || len(value) == 8 {
		t, err = time.ParseInLocation("20060102", value[:min(len(value), 8)], loc)
		return t, true, err
	}
	if strings.HasSuffix(value, "Z") {
		t, err = time.ParseInLocation("20060102T150405Z", value, time.UTC)
		return t, false, err
	}
	if tz := params["TZID"]; len(tz) > 0 {
		if l, locErr := time.LoadLocation(strings.Trim(tz[0], `"`)); locErr == nil {
			loc = l
		}
	}
	t, err = time.ParseInLocation("20060102T150405", value, loc)
	return t, false, err
}

func propTime(ev *ics.VEvent, prop ics.ComponentProperty, loc *time.Location) (time.Time, bool, bool) {
	p := ev.GetProperty(prop)
	if p == nil || p.Value == "" {
		return time.Time{}, false, false
	}
	t, allDay, err := parseICalTime(p.Value, p.ICalParameters, loc)
	if err != nil {
		return time.Time{}, false, false
	}
	return t, allDay, true
}

func propTimes(ev *ics.VEvent, prop ics.ComponentProperty, loc *time.Location) []time.Time {
	var out []time.Time
	for _, p := range ev.GetProperties(prop) {
		for _, v := range strings.Split(p.Value, ",") {
			if t, _, err := parseICalTime(v, p.ICalParameters, loc); err == nil {
				out = append(out, t)
			}
		}
	}
	return out
}

func propText(ev *ics.VEvent, prop ics.ComponentProperty) string {
	p := ev.GetProperty(prop)
	if p == nil {
		return ""
	}
	return strings.TrimSpace(ics.FromText(p.Value))
}

func isCancelled(ev *ics.VEvent) bool {
	return strings.EqualFold(propText(ev, ics.ComponentPropertyStatus), "CANCELLED")
}

// eventDuration is DTEND - DTSTART, else DURATION, else one day (all-day) or zero.
func eventDuration(ev *ics.VEvent, start time.Time, allDay bool, loc *time.Location) time.Duration {
	if end, _, ok := propTime(ev, ics.ComponentPropertyDtEnd, loc); ok && end.After(start) {
		return end.Sub(start)
	}
	if p := ev.GetProperty(ics.ComponentPropertyDuration); p != nil {
		if dur, err := ics.ParseDurationAsTimeDuration(p.Value); err == nil && dur > 0 {
			return dur
		}
	}
	if allDay {
		return 24 * time.Hour
	}
	return 0
}

func describeEvent(ev *ics.VEvent) string {
	var parts []string
	if d := propText(ev, ics.ComponentPropertyDescription); d != "" {
		parts = append(parts, "<p>"+strings.ReplaceAll(html.EscapeString(d), "\n", "<br>")+"</p>")
	}
	if l := propText(ev, ics.ComponentPropertyLocation); l != "" {
		parts = append(parts, "<p>📍 "+html.EscapeString(l)+"</p>")
	}
	return strings.Join(parts, "")
}

func newImportedEvent(ev *ics.VEvent, key string, start time.Time, dur time.Duration, allDay bool, untitled string) importedEvent {
	title := propText(ev, ics.ComponentPropertySummary)
	if title == "" {
		title = untitled
	}
	end := start.Add(dur)
	// An all-day event ends at midnight of the next day: keep it on its last day.
	if allDay && dur > 0 {
		end = end.Add(-time.Minute)
	}
	return importedEvent{Key: key, Title: title, Description: describeEvent(ev), Start: start, End: end, AllDay: allDay}
}

// expandCalendar lists the occurrences to import: every single event that is not over yet,
// and the occurrences of recurring events that start within the horizon.
//
//nolint:gocognit,gocyclo // one pass over masters and their overrides
func expandCalendar(cal *ics.Calendar, now time.Time, loc *time.Location, untitled string) ([]importedEvent, error) {
	horizon := now.Add(calendarImportHorizon)
	masters := map[string]*ics.VEvent{}
	overrides := map[string]map[string]*ics.VEvent{}
	var uids []string
	for _, ev := range cal.Events() {
		uid := ev.Id()
		if uid == "" {
			continue
		}
		if rid, _, ok := propTime(ev, ics.ComponentPropertyRecurrenceId, loc); ok {
			if overrides[uid] == nil {
				overrides[uid] = map[string]*ics.VEvent{}
			}
			overrides[uid][occurrenceID(rid)] = ev
			continue
		}
		if _, seen := masters[uid]; !seen {
			uids = append(uids, uid)
		}
		masters[uid] = ev
	}
	for uid := range overrides {
		if _, ok := masters[uid]; !ok {
			uids = append(uids, uid)
		}
	}
	sort.Strings(uids)

	var out []importedEvent
	add := func(e importedEvent) error {
		if len(out) >= calendarImportMaxEvents {
			return fmt.Errorf("the calendar has more than %d upcoming events", calendarImportMaxEvents)
		}
		out = append(out, e)
		return nil
	}
	// A moved or edited occurrence: imported under its original occurrence key.
	addOverride := func(uid, rid string, ev *ics.VEvent) error {
		if isCancelled(ev) {
			return nil
		}
		start, allDay, ok := propTime(ev, ics.ComponentPropertyDtStart, loc)
		if !ok {
			return nil
		}
		e := newImportedEvent(ev, calendarEventKey(uid, rid), start, eventDuration(ev, start, allDay, loc), allDay, untitled)
		if !e.End.After(now) && !e.Start.After(now) || e.Start.After(horizon) {
			return nil
		}
		return add(e)
	}

	for _, uid := range uids {
		master := masters[uid]
		used := map[string]bool{}
		if master != nil && !isCancelled(master) {
			start, allDay, ok := propTime(master, ics.ComponentPropertyDtStart, loc)
			if !ok {
				continue
			}
			dur := eventDuration(master, start, allDay, loc)
			rules := master.GetProperties(ics.ComponentPropertyRrule)
			if len(rules) == 0 {
				e := newImportedEvent(master, calendarEventKey(uid, ""), start, dur, allDay, untitled)
				if e.End.After(now) || e.Start.After(now) {
					if err := add(e); err != nil {
						return nil, err
					}
				}
			} else {
				set := rrule.Set{}
				valid := true
				for _, p := range rules {
					opt, err := rrule.StrToROptionInLocation(p.Value, start.Location())
					if err != nil {
						valid = false
						break
					}
					opt.Dtstart = start
					r, err := rrule.NewRRule(*opt)
					if err != nil {
						valid = false
						break
					}
					set.RRule(r)
				}
				if !valid {
					log.Debugf("[Calendar import] Skipping event %s with an unsupported recurrence rule", uid)
					continue
				}
				for _, t := range propTimes(master, ics.ComponentPropertyRdate, loc) {
					set.RDate(t)
				}
				for _, t := range propTimes(master, ics.ComponentPropertyExdate, loc) {
					set.ExDate(t)
				}
				for _, occ := range set.Between(now.Add(-dur), horizon, true) {
					rid := occurrenceID(occ)
					if ov, ok := overrides[uid][rid]; ok {
						used[rid] = true
						if err := addOverride(uid, rid, ov); err != nil {
							return nil, err
						}
						continue
					}
					e := newImportedEvent(master, calendarEventKey(uid, rid), occ, dur, allDay, untitled)
					if !e.End.After(now) && !e.Start.After(now) {
						continue
					}
					if err := add(e); err != nil {
						return nil, err
					}
				}
			}
		}
		// Overrides whose original slot is outside the window may have been moved into it.
		rids := make([]string, 0, len(overrides[uid]))
		for rid := range overrides[uid] {
			if !used[rid] {
				rids = append(rids, rid)
			}
		}
		sort.Strings(rids)
		for _, rid := range rids {
			if master != nil && isCancelled(master) {
				break
			}
			if err := addOverride(uid, rid, overrides[uid][rid]); err != nil {
				return nil, err
			}
		}
	}
	return out, nil
}

// ----- Synchronisation -----

var calendarSyncLocks sync.Map

func lockCalendarSource(id int64) func() {
	m, _ := calendarSyncLocks.LoadOrStore(id, &sync.Mutex{})
	mu := m.(*sync.Mutex)
	mu.Lock()
	return mu.Unlock
}

type calendarSyncResult struct {
	created, updated, removed int
}

// SyncCalendarSource fetches one calendar and applies it to its project.
// The outcome is stored on the source, which is returned.
func SyncCalendarSource(ctx context.Context, sourceID int64) (*CalendarSource, error) {
	unlock := lockCalendarSource(sourceID)
	defer unlock()

	s := db.NewSession()
	source := &CalendarSource{}
	has, err := s.ID(sourceID).Get(source)
	s.Close()
	if err != nil {
		return nil, err
	}
	if !has {
		return nil, ErrCalendarSourceDoesNotExist
	}

	result, syncErr := syncCalendarSource(ctx, source, time.Now())

	source.LastSyncedAt = time.Now()
	source.LastError = ""
	if syncErr != nil {
		msg := syncErr.Error()
		if len(msg) > calendarImportMaxErrorChars {
			msg = msg[:calendarImportMaxErrorChars]
		}
		source.LastError = msg
		// A calendar whose project is gone cannot do anything anymore.
		if IsErrProjectDoesNotExist(syncErr) {
			source.Enabled = false
		}
	} else {
		source.LastCreated, source.LastUpdated, source.LastRemoved = result.created, result.updated, result.removed
	}
	s = db.NewSession()
	defer s.Close()
	if _, err := s.ID(source.ID).
		Cols("last_synced_at", "last_error", "last_created", "last_updated", "last_removed", "enabled").
		NoAutoTime().Update(source); err != nil {
		_ = s.Rollback()
		return nil, err
	}
	if err := s.Commit(); err != nil {
		return nil, err
	}
	return source, syncErr
}

//nolint:gocognit,gocyclo // one reconciliation pass
func syncCalendarSource(ctx context.Context, source *CalendarSource, now time.Time) (calendarSyncResult, error) {
	result := calendarSyncResult{}
	cal, err := fetchCalendarFeed(ctx, source.URL)
	if err != nil {
		return result, err
	}

	s := db.NewSession()
	defer s.Close()

	u, err := user.GetUserByID(s, source.UserID)
	if err != nil {
		return result, err
	}
	if err := checkCalendarTargetProject(s, u, source.ProjectID); err != nil {
		return result, err
	}

	events, err := expandCalendar(cal, now, config.GetTimeZone(), i18n.T(u.Lang(), "fork.calendar_import.untitled"))
	if err != nil {
		return result, err
	}

	stored := []*CalendarImportedEvent{}
	if err := s.Where("source_id = ?", source.ID).Find(&stored); err != nil {
		return result, err
	}
	byKey := make(map[string]*CalendarImportedEvent, len(stored))
	for _, row := range stored {
		byKey[row.EventKey] = row
	}

	apply := func() error {
		for i := range events {
			ev := &events[i]
			row, known := byKey[ev.Key]
			if known {
				delete(byKey, ev.Key)
				if row.ContentHash == ev.hash() {
					continue
				}
				task, err := GetTaskByIDSimple(s, row.TaskID)
				if err == nil {
					task.Title, task.Description = ev.Title, ev.Description
					task.StartDate, task.EndDate, task.DueDate = ev.Start, ev.End, ev.End
					if err := task.updateSingleTask(s, u, []string{"title", "description", "start_date", "end_date", "due_date"}); err != nil {
						return err
					}
					result.updated++
				} else if !IsErrTaskDoesNotExist(err) {
					return err
				}
				// A task deleted by hand stays deleted.
				row.ContentHash, row.OccurrenceStart, row.OccurrenceEnd = ev.hash(), ev.Start, ev.End
				if _, err := s.ID(row.ID).Cols("content_hash", "occurrence_start", "occurrence_end").Update(row); err != nil {
					return err
				}
				continue
			}

			task := &Task{
				Title:       ev.Title,
				Description: ev.Description,
				ProjectID:   source.ProjectID,
				StartDate:   ev.Start,
				EndDate:     ev.End,
				DueDate:     ev.End,
			}
			if err := task.Create(s, u); err != nil {
				return err
			}
			if _, err := s.Insert(&CalendarImportedEvent{
				SourceID:        source.ID,
				EventKey:        ev.Key,
				TaskID:          task.ID,
				ContentHash:     ev.hash(),
				OccurrenceStart: ev.Start,
				OccurrenceEnd:   ev.End,
			}); err != nil {
				return err
			}
			result.created++
		}

		for _, row := range byKey {
			// Past events leave the feed's window; their tasks are kept.
			if row.OccurrenceEnd.After(now) {
				if _, err := GetTaskByIDSimple(s, row.TaskID); err == nil {
					if err := (&Task{ID: row.TaskID}).Delete(s, u); err != nil {
						return err
					}
					result.removed++
				} else if !IsErrTaskDoesNotExist(err) {
					return err
				}
			}
			if _, err := s.ID(row.ID).Delete(&CalendarImportedEvent{}); err != nil {
				return err
			}
		}
		return nil
	}

	if err := apply(); err != nil {
		_ = s.Rollback()
		return calendarSyncResult{}, err
	}
	return result, s.Commit()
}

// RegisterCalendarImportCron synchronises every enabled calendar every 15 minutes.
func RegisterCalendarImportCron() {
	if err := cron.Schedule(calendarImportSchedule, syncAllCalendarSources); err != nil {
		log.Fatalf("Could not register the calendar import cron: %s", err)
	}
}

func syncAllCalendarSources() {
	s := db.NewSession()
	ids := []int64{}
	err := s.Table("fork_calendar_sources").Where("enabled = ?", true).Cols("id").Find(&ids)
	s.Close()
	if err != nil {
		log.Errorf("[Calendar import] Could not list calendars: %s", err)
		return
	}
	for _, id := range ids {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
		if _, err := SyncCalendarSource(ctx, id); err != nil && !errors.Is(err, context.Canceled) {
			log.Warningf("[Calendar import] Calendar %d: %s", id, err)
		}
		cancel()
	}
}
