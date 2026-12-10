package service

import (
	"bytes"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
)

// UninstallCommand removes the service of the account that runs it.
const UninstallCommand = "sudo bench-daemon uninstall"

// ErrUnitUnreadable means an installed service file could not be read or
// parsed, so the account it belongs to is not known.
var ErrUnitUnreadable = errors.New("the installed service file cannot be read")

var errNoUserName = errors.New("it has no UserName")

// ForeignServiceError means the system-wide service file belongs to another
// account. A Mac has one headless service, so installing over it would stop
// that account's daemon.
type ForeignServiceError struct {
	// Account is the account the installed service file runs the daemon as.
	Account string

	// Path is the installed service file.
	Path string
}

func (e *ForeignServiceError) Error() string {
	return fmt.Sprintf("the headless service at %s belongs to the account %q, and a Mac has one headless service; "+
		"nothing was changed. Run `%s` from that account to remove it first", e.Path, e.Account, UninstallCommand)
}

// Conflict says whether the installed property list is not this account's: it
// is nil when there is none or when its UserName is this account's, a
// *ForeignServiceError when it names another account, and an error wrapping
// ErrUnitUnreadable when the file cannot be parsed or names no account.
func (l LaunchDaemon) Conflict() error {
	path := l.UnitPath()
	data, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("%w: %s: %w", ErrUnitUnreadable, path, err)
	}

	account, err := plistUserName(data)
	if err != nil {
		return fmt.Errorf("%w: %s: %w; nothing was changed. Remove it with `%s` from the account that installed it, or delete it as root",
			ErrUnitUnreadable, path, err, UninstallCommand)
	}
	if account != l.Username {
		return &ForeignServiceError{Account: account, Path: path}
	}
	return nil
}

// plistUserName is the string a property list's top-level UserName key holds.
func plistUserName(data []byte) (string, error) {
	decoder := xml.NewDecoder(bytes.NewReader(data))
	for {
		token, err := decoder.Token()
		if err != nil {
			return "", fmt.Errorf("find the top-level dict: %w", err)
		}
		if start, ok := token.(xml.StartElement); ok && start.Name.Local == "dict" {
			return userNameInDict(decoder)
		}
	}
}

func userNameInDict(decoder *xml.Decoder) (string, error) {
	for {
		token, err := decoder.Token()
		if errors.Is(err, io.EOF) {
			return "", errNoUserName
		}
		if err != nil {
			return "", err
		}
		switch element := token.(type) {
		case xml.EndElement:
			return "", errNoUserName
		case xml.StartElement:
			account, found, err := userNameFromEntry(decoder, element)
			if err != nil || found {
				return account, err
			}
		}
	}
}

func userNameFromEntry(decoder *xml.Decoder, key xml.StartElement) (string, bool, error) {
	if key.Name.Local != "key" {
		return "", false, fmt.Errorf("expected a key, found <%s>", key.Name.Local)
	}
	var name string
	if err := decoder.DecodeElement(&name, &key); err != nil {
		return "", false, err
	}
	value, err := nextStart(decoder)
	if err != nil {
		return "", false, err
	}
	if name != "UserName" {
		return "", false, decoder.Skip()
	}
	if value.Name.Local != "string" {
		return "", false, errors.New("its UserName is not a string")
	}
	var account string
	if err := decoder.DecodeElement(&account, &value); err != nil {
		return "", false, err
	}
	if account == "" {
		return "", false, errNoUserName
	}
	return account, true, nil
}

func nextStart(decoder *xml.Decoder) (xml.StartElement, error) {
	for {
		token, err := decoder.Token()
		if err != nil {
			return xml.StartElement{}, err
		}
		if start, ok := token.(xml.StartElement); ok {
			return start, nil
		}
		if _, ok := token.(xml.EndElement); ok {
			return xml.StartElement{}, errors.New("a key has no value")
		}
	}
}
