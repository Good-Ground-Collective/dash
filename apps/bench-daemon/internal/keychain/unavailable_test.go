package keychain

import (
	"errors"
	"strings"
	"testing"
)

func TestUnavailableErrorOnLinuxNamesTheSecretService(t *testing.T) {
	cause := errors.New("dbus: no session bus")
	err := &UnavailableError{OS: "linux", Cause: cause}

	for _, want := range []string{"Secret Service"} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("Error() = %q, want it to contain %q", err.Error(), want)
		}
	}
	if !errors.Is(err, cause) {
		t.Errorf("errors.Is(%v, cause) = false, want true", err)
	}
}

func TestUnavailableErrorOnMacNamesTheKeychain(t *testing.T) {
	err := &UnavailableError{OS: "darwin", Cause: errors.New("exit status 1")}

	if !strings.Contains(err.Error(), "system keychain") {
		t.Errorf("Error() = %q, want it to name the system keychain", err.Error())
	}
}
