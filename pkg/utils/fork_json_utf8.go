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
	"fmt"
	"unicode/utf8"
)

// InvalidUTF8Error locates the first byte which makes a request body invalid UTF-8.
type InvalidUTF8Error struct {
	Offset int
	Byte   byte
}

func (e *InvalidUTF8Error) Error() string {
	return fmt.Sprintf("the text is not valid UTF-8 (byte 0x%02X at offset %d), nothing was saved. Encode the request body as UTF-8 and send it again", e.Byte, e.Offset)
}

// CheckUTF8 rejects bytes encoding/json would silently replace with U+FFFD, losing the original character.
func CheckUTF8(data []byte) error {
	if utf8.Valid(data) {
		return nil
	}
	for i := 0; i < len(data); {
		r, size := utf8.DecodeRune(data[i:])
		if r == utf8.RuneError && size == 1 {
			return &InvalidUTF8Error{
				Offset: i,
				Byte:   data[i],
			}
		}
		i += size
	}
	return nil
}

// CheckJSONText rejects JSON bodies whose text can't be stored as it was sent.
func CheckJSONText(data []byte) error {
	if err := CheckUTF8(data); err != nil {
		return err
	}
	return CheckJSONForNUL(data)
}
