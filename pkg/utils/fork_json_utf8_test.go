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

package utils

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestCheckUTF8(t *testing.T) {
	for _, in := range []string{
		"",
		`{"a":"b"}`,
		`{"a":"Réglages d’été 🦙"}`,
		// A U+FFFD already present in the text is valid: damaged texts must stay editable.
		`{"a":"R�glages"}`,
	} {
		require.NoError(t, CheckUTF8([]byte(in)), in)
	}

	cases := []struct {
		name   string
		in     string
		offset int
		b      byte
	}{
		{
			name:   "Windows-1252 accent",
			in:     "{\"a\":\"R\xe9glages\"}",
			offset: 7,
			b:      0xe9,
		},
		{
			name:   "Windows-1252 apostrophe after valid text",
			in:     "{\"a\":\"é�l\x92\"}",
			offset: 12,
			b:      0x92,
		},
		{
			name:   "truncated character",
			in:     "\"\xc3\"",
			offset: 1,
			b:      0xc3,
		},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			var invalid *InvalidUTF8Error
			require.ErrorAs(t, CheckUTF8([]byte(c.in)), &invalid)
			assert.Equal(t, c.offset, invalid.Offset)
			assert.Equal(t, c.b, invalid.Byte)
		})
	}
}

func TestCheckJSONText(t *testing.T) {
	require.NoError(t, CheckJSONText([]byte(`{"a":"é"}`)))
	require.ErrorIs(t, CheckJSONText([]byte(`{"a":"\u0000"}`)), ErrJSONContainsNUL)
	require.Error(t, CheckJSONText([]byte("{\"a\":\"\xe9\"}")))
}
