package keychain

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"os/user"
	"path/filepath"
	"strings"
)

const (
	securityPath = "/usr/bin/security"

	notFoundExitCode = 44

	base64Prefix = "go-keyring-base64:"
	hexPrefix    = "go-keyring-encoded:"

	loginKeychainName = "login.keychain-db"
)

// SecurityRunner runs the macOS `security` tool with args and stdin, and
// returns what it printed on stdout. A failure carries the tool's exit status
// through an ExitCode method. Neither stdout nor stdin may appear in an error,
// because they hold the key.
type SecurityRunner interface {
	Run(ctx context.Context, args []string, stdin string) ([]byte, error)
}

// ExecSecurityRunner runs /usr/bin/security on this machine.
type ExecSecurityRunner struct{}

// Run runs the security tool. Its errors are the bare *exec.ExitError, whose
// text is only the exit status.
func (ExecSecurityRunner) Run(ctx context.Context, args []string, stdin string) ([]byte, error) {
	cmd := exec.CommandContext(ctx, securityPath, args...)
	cmd.Stdin = strings.NewReader(stdin)
	var stdout bytes.Buffer
	cmd.Stdout = &stdout
	if err := cmd.Run(); err != nil {
		return nil, err
	}
	return stdout.Bytes(), nil
}

// MacKeychain keeps items in the user's login keychain, named by path so the
// item is found from any security session, including a LaunchDaemon's, whose
// default search list holds only the System keychain. Its zero value is ready
// to use.
type MacKeychain struct {
	// Runner runs the security tool. It defaults to ExecSecurityRunner.
	Runner SecurityRunner

	// Home is the home directory holding Library/Keychains. It defaults to
	// $HOME, then the current user's home.
	Home string
}

// path is the login keychain file, or "" when it does not exist, which sends
// security to its default search list.
func (m MacKeychain) path() string {
	home := m.Home
	if home == "" {
		home = os.Getenv("HOME")
	}
	if home == "" {
		if current, err := user.Current(); err == nil {
			home = current.HomeDir
		}
	}
	if home == "" {
		return ""
	}
	login := filepath.Join(home, "Library", "Keychains", loginKeychainName)
	if _, err := os.Stat(login); err != nil {
		return ""
	}
	return login
}

// Location says which keychain the key is searched for in.
func (m MacKeychain) Location() string {
	if path := m.path(); path != "" {
		return "in the login keychain (" + path + ")"
	}
	return "in the default keychain search list"
}

func (m MacKeychain) runner() SecurityRunner {
	if m.Runner != nil {
		return m.Runner
	}
	return ExecSecurityRunner{}
}

func withKeychain(args []string, keychain string) []string {
	if keychain == "" {
		return args
	}
	return append(args, keychain)
}

// get returns the stored value, ErrNoKey when absent and ErrLocked when the
// keychain is locked.
func (m MacKeychain) get(ctx context.Context, account string) (string, error) {
	args := withKeychain([]string{"find-generic-password", "-s", Service, "-a", account, "-w"}, m.path())
	out, err := m.runner().Run(ctx, args, "")
	if err != nil {
		return "", classify(err)
	}
	return decode(strings.TrimSpace(string(out)))
}

// set stores value, replacing any item. The value goes to `security -i` on
// stdin, never in argv, base64-encoded as go-keyring does so keys written by
// either are read by both.
func (m MacKeychain) set(ctx context.Context, account, value string) error {
	encoded := base64Prefix + base64.StdEncoding.EncodeToString([]byte(value))
	command := fmt.Sprintf("add-generic-password -U -s %s -a %s -w %s", quote(Service), quote(account), quote(encoded))
	if path := m.path(); path != "" {
		command += " " + quote(path)
	}
	if _, err := m.runner().Run(ctx, []string{"-i"}, command+"\n"); err != nil {
		return classify(err)
	}
	return nil
}

// remove deletes the item, returning ErrNoKey when absent.
func (m MacKeychain) remove(ctx context.Context, account string) error {
	args := withKeychain([]string{"delete-generic-password", "-s", Service, "-a", account}, m.path())
	if _, err := m.runner().Run(ctx, args, ""); err != nil {
		return classify(err)
	}
	return nil
}

// classify maps security's exit status to the package's sentinels, keeping
// the original error for anything else.
func classify(err error) error {
	var exit interface{ ExitCode() int }
	if !errors.As(err, &exit) {
		return err
	}
	switch exit.ExitCode() {
	case notFoundExitCode:
		return ErrNoKey
	case lockedExitCode:
		return fmt.Errorf("%w (%w)", ErrLocked, err)
	}
	return err
}

func decode(value string) (string, error) {
	switch {
	case strings.HasPrefix(value, base64Prefix):
		decoded, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(value, base64Prefix))
		return string(decoded), err
	case strings.HasPrefix(value, hexPrefix):
		decoded, err := hex.DecodeString(strings.TrimPrefix(value, hexPrefix))
		return string(decoded), err
	}
	return value, nil
}

func quote(word string) string {
	return "'" + strings.ReplaceAll(word, "'", `'\''`) + "'"
}
