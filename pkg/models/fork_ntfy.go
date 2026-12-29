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
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"code.vikunja.io/api/pkg/log"
	"code.vikunja.io/api/pkg/version"

	"xorm.io/xorm"
)

// Fork feature: per-user ntfy (https://ntfy.sh) push notifications.
// The user stores one ntfy server + topic in their settings; per-project
// rules (see fork_notification_rules.go) decide which events are pushed there.

const (
	ntfyDefaultServer   = "https://ntfy.sh"
	ntfyDefaultPriority = 3
	maxNtfyErrorBody    = 1024
)

// NtfySettings holds the ntfy configuration of one user.
type NtfySettings struct {
	ID              int64  `xorm:"bigint autoincr not null unique pk" json:"-"`
	UserID          int64  `xorm:"bigint not null unique" json:"-"`
	Enabled         bool   `xorm:"not null default false" json:"enabled" doc:"Whether ntfy pushes are sent at all. Disabling keeps the configuration."`
	ServerURL       string `xorm:"varchar(500) not null" json:"server_url" maxLength:"500" doc:"Base URL of the ntfy server, e.g. https://ntfy.sh. Defaults to https://ntfy.sh when empty."`
	Topic           string `xorm:"varchar(250) not null" json:"topic" maxLength:"250" doc:"The default topic pushes are published to. Projects may override it."`
	Token           string `xorm:"varchar(500) null" json:"token,omitempty" maxLength:"500" doc:"Optional access token (Bearer) for protected topics. Write-only: never returned; send an empty value to keep the stored one."`
	ClearToken      bool   `xorm:"-" json:"clear_token,omitempty" doc:"Set to true to remove the stored access token."`
	HasToken        bool   `xorm:"-" json:"has_token" readOnly:"true" doc:"Whether an access token is stored."`
	Username        string `xorm:"varchar(250) null" json:"username" maxLength:"250" doc:"Optional user name for HTTP basic authentication. When set, pushes use basic auth instead of the access token."`
	Password        string `xorm:"varchar(500) null" json:"password,omitempty" maxLength:"500" doc:"Password for basic authentication. Write-only: never returned; send an empty value to keep the stored one."`
	ClearPassword   bool   `xorm:"-" json:"clear_password,omitempty" doc:"Set to true to remove the stored password."`
	HasPassword     bool   `xorm:"-" json:"has_password" readOnly:"true" doc:"Whether a basic auth password is stored."`
	DefaultPriority int    `xorm:"int not null default 3" json:"default_priority" minimum:"1" maximum:"5" doc:"ntfy priority (1 = min, 3 = default, 5 = max) used for pushes."`
	ActionsEnabled  bool   `xorm:"not null default false" json:"actions_enabled,omitempty" doc:"Whether notifications carry buttons to complete or postpone the task. The buttons work without a login for 24 hours, so anyone who can read the topic can use them: protect the topic."`

	Created time.Time `xorm:"created not null" json:"created" readOnly:"true" doc:"When the settings were first saved."`
	Updated time.Time `xorm:"updated not null" json:"updated" readOnly:"true" doc:"When the settings were last changed."`
}

// TableName holds the table name for ntfy settings
func (*NtfySettings) TableName() string {
	return "fork_ntfy_settings"
}

// GetNtfySettings returns the stored ntfy settings for a user, or defaults if none exist.
func GetNtfySettings(s *xorm.Session, userID int64) (*NtfySettings, error) {
	settings := &NtfySettings{}
	has, err := s.Where("user_id = ?", userID).Get(settings)
	if err != nil {
		return nil, err
	}
	if !has {
		return &NtfySettings{UserID: userID, ServerURL: ntfyDefaultServer, DefaultPriority: ntfyDefaultPriority}, nil
	}
	return settings, nil
}

// Mask clears the write-only token and password so they are never echoed back.
func (n *NtfySettings) Mask() {
	n.HasToken = n.Token != ""
	n.Token = ""
	n.ClearToken = false
	n.HasPassword = n.Password != ""
	n.Password = ""
	n.ClearPassword = false
}

func (n *NtfySettings) normalize() error {
	n.ServerURL = strings.TrimRight(strings.TrimSpace(n.ServerURL), "/")
	if n.ServerURL == "" {
		n.ServerURL = ntfyDefaultServer
	}
	u, err := url.Parse(n.ServerURL)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return InvalidFieldError([]string{"server_url"})
	}
	n.Topic = strings.TrimSpace(n.Topic)
	n.Username = strings.TrimSpace(n.Username)
	if strings.Contains(n.Username, ":") {
		return InvalidFieldError([]string{"username"})
	}
	if n.Enabled && n.Topic == "" {
		return InvalidFieldError([]string{"topic"})
	}
	if !validNtfyTopic(n.Topic) {
		return InvalidFieldError([]string{"topic"})
	}
	if n.DefaultPriority == 0 {
		n.DefaultPriority = ntfyDefaultPriority
	}
	if n.DefaultPriority < 1 || n.DefaultPriority > 5 {
		return InvalidFieldError([]string{"default_priority"})
	}
	return nil
}

// validNtfyTopic mirrors ntfy's own topic rule: [-_A-Za-z0-9]{1,64}. Empty is allowed here.
func validNtfyTopic(topic string) bool {
	if len(topic) > 64 {
		return false
	}
	for _, r := range topic {
		valid := r == '-' || r == '_' || (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9')
		if !valid {
			return false
		}
	}
	return true
}

// SaveNtfySettings creates or updates the ntfy settings of a user.
// An empty token or password keeps the stored one unless ClearToken / ClearPassword is set.
// Removing the user name also removes the password.
func SaveNtfySettings(s *xorm.Session, userID int64, in *NtfySettings) (*NtfySettings, error) {
	if err := in.normalize(); err != nil {
		return nil, err
	}
	existing, err := GetNtfySettings(s, userID)
	if err != nil {
		return nil, err
	}

	// Buttons already sent must not outlive the choice to have them, or stay usable by readers of a previous topic.
	if !in.Enabled || !in.ActionsEnabled || existing.ServerURL != in.ServerURL || existing.Topic != in.Topic {
		if err := deleteNtfyActionTokensOfUser(s, userID); err != nil {
			return nil, err
		}
	}

	existing.Enabled = in.Enabled
	existing.ActionsEnabled = in.ActionsEnabled
	existing.ServerURL = in.ServerURL
	existing.Topic = in.Topic
	existing.DefaultPriority = in.DefaultPriority
	switch {
	case in.ClearToken:
		existing.Token = ""
	case in.Token != "":
		existing.Token = in.Token
	}
	existing.Username = in.Username
	switch {
	case in.ClearPassword || in.Username == "":
		existing.Password = ""
	case in.Password != "":
		existing.Password = in.Password
	}

	if existing.ID == 0 {
		existing.UserID = userID
		_, err = s.Insert(existing)
	} else {
		_, err = s.ID(existing.ID).
			Cols("enabled", "server_url", "topic", "token", "username", "password", "default_priority", "actions_enabled").
			Update(existing)
	}
	if err != nil {
		return nil, err
	}
	return existing, nil
}

// NtfyMessage is one push sent to ntfy (JSON publishing, see https://docs.ntfy.sh/publish/#publish-as-json).
type NtfyMessage struct {
	Topic    string        `json:"topic"`
	Title    string        `json:"title,omitempty"`
	Message  string        `json:"message"`
	Priority int           `json:"priority,omitempty"`
	Tags     []string      `json:"tags,omitempty"`
	Click    string        `json:"click,omitempty"`
	Actions  []*NtfyAction `json:"actions,omitempty"`
}

// ErrNtfyNotConfigured is returned when a push is requested without a usable configuration.
var ErrNtfyNotConfigured = fmt.Errorf("ntfy is not configured")

// SendNtfy publishes a message with the given settings. topic overrides the default topic when set.
func SendNtfy(ctx context.Context, settings *NtfySettings, topic string, msg *NtfyMessage) error {
	if settings == nil || settings.ServerURL == "" {
		return ErrNtfyNotConfigured
	}
	if topic == "" {
		topic = settings.Topic
	}
	if topic == "" {
		return ErrNtfyNotConfigured
	}
	msg.Topic = topic
	if msg.Priority == 0 {
		msg.Priority = settings.DefaultPriority
	}

	payload, err := json.Marshal(msg)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, strings.TrimRight(settings.ServerURL, "/"), bytes.NewReader(payload))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", "Vikunja/"+version.Version)
	// Basic auth (user name and password) takes precedence over the access token.
	switch {
	case settings.Username != "":
		req.SetBasicAuth(settings.Username, settings.Password)
	case settings.Token != "":
		req.Header.Set("Authorization", "Bearer "+settings.Token)
	}

	// Same SSRF-safe client and timeout as webhooks.
	res, err := getWebhookHTTPClient().Do(req) // #nosec G704 -- URL is the user-configured ntfy server
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode > 399 {
		body, _ := io.ReadAll(io.LimitReader(res.Body, maxNtfyErrorBody)) // body is only used for the log line
		log.Errorf("ntfy server returned status %d: %s", res.StatusCode, body)
		return fmt.Errorf("ntfy server returned status %d", res.StatusCode)
	}
	return nil
}
