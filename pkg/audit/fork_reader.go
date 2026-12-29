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

package audit

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"
)

// Fork: reads the audit log back for the "Logs" page of the admin panel.

const (
	readChunkSize = 64 * 1024
	// Entries are written in order, but two concurrent writers can swap theirs.
	readClockMargin = time.Minute
)

// Query filters audit entries. Zero values do not filter.
type Query struct {
	// ActionPrefix is matched against the start of the action, e.g. "auth.".
	ActionPrefix string
	ActorUserID  int64
	Outcome      string
	Search       string
	From         time.Time
	To           time.Time
	// Before is the event id the previous page ended with.
	Before string
}

var errStopReading = errors.New("stop reading")

// Read calls fn for every matching entry, newest first, until fn returns false.
// It goes through the current file, then through the rotated ones.
func Read(ctx context.Context, q *Query, fn func(*Entry) bool) error {
	files, err := openLogFilesForReading()
	defer func() {
		for _, f := range files {
			_ = f.Close()
		}
	}()
	if err != nil {
		return err
	}

	search := strings.ToLower(q.Search)
	waiting := q.Before != ""
	for _, f := range files {
		err := readLinesBackwards(f, func(line []byte) error {
			if err := ctx.Err(); err != nil {
				return err
			}
			entry := &Entry{}
			// A crash can leave a truncated line behind, which must not hide the others.
			if err := json.Unmarshal(line, entry); err != nil {
				return nil //nolint:nilerr // the line is skipped on purpose
			}
			if waiting {
				waiting = entry.EventID != q.Before
				return nil
			}
			if !q.From.IsZero() && entry.Timestamp.Before(q.From.Add(-readClockMargin)) {
				return errStopReading
			}
			if q.matches(entry, search) && !fn(entry) {
				return errStopReading
			}
			return nil
		})
		if errors.Is(err, errStopReading) {
			return nil
		}
		if err != nil {
			return fmt.Errorf("could not read audit log: %w", err)
		}
	}
	return nil
}

func (q *Query) matches(e *Entry, search string) bool {
	switch {
	case !strings.HasPrefix(e.Action, q.ActionPrefix),
		q.ActorUserID > 0 && e.Actor != UserActor(q.ActorUserID),
		q.Outcome != "" && e.Outcome != q.Outcome,
		!q.From.IsZero() && e.Timestamp.Before(q.From),
		!q.To.IsZero() && e.Timestamp.After(q.To):
		return false
	}
	if search == "" {
		return true
	}
	for _, v := range []string{e.Action, e.Reason, e.Source.IP, e.Source.UserAgent, e.RequestID} {
		if strings.Contains(strings.ToLower(v), search) {
			return true
		}
	}
	return false
}

// Everything is opened under the lock: a rotation in between would show a file twice or not at all.
func openLogFilesForReading() (files []*os.File, err error) {
	mu.Lock()
	defer mu.Unlock()

	if !initialized {
		return nil, nil
	}

	ext := filepath.Ext(logfilePath)
	rotated, err := filepath.Glob(strings.TrimSuffix(logfilePath, ext) + "-*" + ext)
	if err != nil {
		return nil, fmt.Errorf("could not list rotated audit log files: %w", err)
	}
	// The rotation time is part of the name.
	slices.Sort(rotated)
	slices.Reverse(rotated)

	for _, path := range append([]string{logfilePath}, rotated...) {
		f, err := os.Open(path)
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err != nil {
			return files, fmt.Errorf("could not open audit log file: %w", err)
		}
		files = append(files, f)
	}
	return files, nil
}

// readLinesBackwards calls fn for every non-empty line, last one first.
func readLinesBackwards(f *os.File, fn func([]byte) error) error {
	info, err := f.Stat()
	if err != nil {
		return err
	}

	var rest []byte // the start of a line which continues in the previous chunk
	for offset := info.Size(); offset > 0; {
		size := min(offset, readChunkSize)
		offset -= size
		chunk := make([]byte, size, size+int64(len(rest)))
		if _, err := f.ReadAt(chunk, offset); err != nil && !errors.Is(err, io.EOF) {
			return err
		}
		chunk = append(chunk, rest...)
		for {
			i := bytes.LastIndexByte(chunk, '\n')
			if i < 0 {
				break
			}
			if line := chunk[i+1:]; len(line) > 0 {
				if err := fn(line); err != nil {
					return err
				}
			}
			chunk = chunk[:i]
		}
		rest = chunk
	}
	if len(rest) > 0 {
		return fn(rest)
	}
	return nil
}
