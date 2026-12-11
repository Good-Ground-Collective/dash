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

// securityRunner runs the macOS `security` tool with args and stdin, and
// returns what it printed on stdout. A failure carries the tool's exit status
// through an ExitCode method. Neither stdout nor stdin may appear in an error,
// because they hold the key.
type securityRunner interface {
	Run(ctx context.Context, args []string, stdin string) ([]byte, error)
}

// execSecurityRunner runs /usr/bin/security on this machine.
type execSecurityRunner struct{}

// Run runs the security tool. Its errors never include stdout or stdin; a
// nonzero exit is an *exec.ExitError, with security's own diagnostic added
// when the call had no stdin (a `security -i` diagnostic may echo the command
// it read, which holds the key).
func (execSecurityRunner) Run(ctx context.Context, args []string, stdin string) ([]byte, error) {
	cmd := exec.CommandContext(ctx, securityPath, args...)
	cmd.Stdin = strings.NewReader(stdin)
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr

	err := cmd.Run()
	if err == nil {
		return stdout.Bytes(), nil
	}

	diagnostic := strings.TrimSpace(stderr.String())
	if stdin != "" || diagnostic == "" {
		return nil, err
	}
	return nil, fmt.Errorf("%w: %s", err, diagnostic)
}

// macKeychain keeps items in the user's login keychain, named by path so the
// item is found from any security session, including a LaunchDaemon's, whose
// default search list holds only the System keychain.
type macKeychain struct {
	// runner runs the security tool. Nil means execSecurityRunner.
	runner securityRunner

	// home is the home directory holding Library/Keychains. Empty means the
	// default search list.
	home string
}

// path is the login keychain file, or "" when it does not exist, which sends
// security to its default search list.
func (m macKeychain) path() string {
	if m.home == "" {
		return ""
	}

	login := filepath.Join(m.home, "Library", "Keychains", loginKeychainName)
	if _, err := os.Stat(login); err != nil {
		return ""
	}
	return login
}

// location says which keychain the key is searched for in.
func (m macKeychain) location() string {
	if path := m.path(); path != "" {
		return "in the login keychain (" + path + ")"
	}
	return "in the default keychain search list"
}

func (m macKeychain) run(ctx context.Context, args []string, stdin string) ([]byte, error) {
	if m.runner != nil {
		return m.runner.Run(ctx, args, stdin)
	}
	return execSecurityRunner{}.Run(ctx, args, stdin)
}

func withKeychain(args []string, keychain string) []string {
	if keychain == "" {
		return args
	}
	return append(args, keychain)
}

// get returns the stored value, ErrNoKey when absent and ErrLocked when the
// keychain is locked.
func (m macKeychain) get(ctx context.Context, account string) (string, error) {
	args := withKeychain([]string{"find-generic-password", "-s", Service, "-a", account, "-w"}, m.path())
	out, err := m.run(ctx, args, "")
	if err != nil {
		return "", classify(err)
	}
	return decode(strings.TrimSpace(string(out)))
}

// set stores value, replacing any item. The value goes to `security -i` on
// stdin, never in argv, base64-encoded as go-keyring does so keys written by
// either are read by both. `security -i` exits with the status of the command
// it ran, so exit 36 still means locked.
func (m macKeychain) set(ctx context.Context, account, value string) error {
	path := m.path()
	if strings.ContainsAny(path, "\r\n") {
		return fmt.Errorf("login keychain path %q contains a line break, which security -i cannot accept", path)
	}

	encoded := base64Prefix + base64.StdEncoding.EncodeToString([]byte(value))
	command := fmt.Sprintf("add-generic-password -U -s %s -a %s -w %s", quote(Service), quote(account), quote(encoded))
	if path != "" {
		command += " " + quote(path)
	}
	if _, err := m.run(ctx, []string{"-i"}, command+"\n"); err != nil {
		return classify(err)
	}
	return nil
}

// remove deletes the item, returning ErrNoKey when absent.
func (m macKeychain) remove(ctx context.Context, account string) error {
	args := withKeychain([]string{"delete-generic-password", "-s", Service, "-a", account}, m.path())
	if _, err := m.run(ctx, args, ""); err != nil {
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
	if encoded, ok := strings.CutPrefix(value, base64Prefix); ok {
		decoded, err := base64.StdEncoding.DecodeString(encoded)
		return string(decoded), err
	}
	if encoded, ok := strings.CutPrefix(value, hexPrefix); ok {
		decoded, err := hex.DecodeString(encoded)
		return string(decoded), err
	}
	return value, nil
}

// quote wraps word in double quotes for the `security -i` line parser, which
// is not a shell: a backslash makes the next character literal, so a backslash
// and a double quote are escaped with a backslash. A line break cannot be
// escaped, because the tool reads one command per line; callers must refuse
// any word containing '\n' or '\r' instead of quoting it.
func quote(word string) string {
	escaped := strings.NewReplacer(`\`, `\\`, `"`, `\"`).Replace(word)
	return `"` + escaped + `"`
}
