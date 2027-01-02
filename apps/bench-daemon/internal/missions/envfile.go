package missions

import (
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"syscall"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/heartbeats"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/redact"
)

const (
	envFileName     = "bench-daemon.env"
	maxEnvFileBytes = 64 << 10
	ghLoginVariable = "FLIGHT_RULES_GH_LOGIN"
)

var envNamePattern = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*$`)

// ResolveEnvFilePath finds the daemon's opt-in environment file in the
// configuration directory the hooks use for hooks.json.
func ResolveEnvFilePath(getenv func(string) string, home string) string {
	return filepath.Join(heartbeats.ResolveConfigDir(getenv, home), envFileName)
}

type envVar struct {
	Name  string
	Value string
}

// envFile reads the opt-in environment file for the `flight-rules` commands.
// The file is opened without following a symlink and checked through the open
// descriptor, so what is checked is what is read. Its permissions and its
// owner, which must be the user ID passed to read, are checked on every read,
// since a chmod leaves the modification time alone; its contents are parsed
// again only when the modification time or size changes.
// Anything doubtful makes the file count as absent. The reason is logged once
// for each distinct state, and never includes a value.
type envFile struct {
	cached    bool
	modTime   time.Time
	size      int64
	vars      []envVar
	problem   string
	announced string
}

func (f *envFile) read(path string, owner int, log func(format string, args ...any)) []envVar {
	if path == "" {
		return nil
	}

	vars, problem := f.load(path, owner)
	if problem != f.announced {
		f.announced = problem
		if problem != "" {
			log("ignoring mission status environment file %s: %s", path, problem)
		}
	}
	return vars
}

func (f *envFile) load(path string, owner int) ([]envVar, string) {
	file, err := os.OpenFile(path, os.O_RDONLY|syscall.O_NOFOLLOW|syscall.O_NONBLOCK, 0)
	switch {
	case errors.Is(err, os.ErrNotExist):
		f.cached = false
		return nil, ""
	case errors.Is(err, syscall.ELOOP):
		f.cached = false
		return nil, "it is a symlink"
	case err != nil:
		f.cached = false
		return nil, "it could not be opened: " + errnoText(err)
	}
	defer func() { _ = file.Close() }()

	info, err := file.Stat()
	if err != nil {
		f.cached = false
		return nil, "it could not be inspected: " + errnoText(err)
	}
	if !info.Mode().IsRegular() {
		f.cached = false
		return nil, "it is not a regular file"
	}
	if mode := octalMode(info.Mode()); mode&^0o600 != 0 {
		f.cached = false
		return nil, fmt.Sprintf("its mode is %04o, broader than 0600", mode)
	}
	stat, ok := info.Sys().(*syscall.Stat_t)
	if !ok || int(stat.Uid) != owner {
		f.cached = false
		return nil, "it is not owned by the user running the daemon"
	}

	if f.cached && f.modTime.Equal(info.ModTime()) && f.size == info.Size() {
		return f.vars, f.problem
	}

	f.cached = true
	f.modTime = info.ModTime()
	f.size = info.Size()
	f.vars, f.problem = nil, ""

	raw, err := io.ReadAll(io.LimitReader(file, maxEnvFileBytes+1))
	switch {
	case err != nil:
		f.problem = "it could not be read: " + errnoText(err)
	case len(raw) > maxEnvFileBytes:
		f.problem = fmt.Sprintf("it is larger than %d bytes", maxEnvFileBytes)
	default:
		f.vars, f.problem = parseEnvFile(string(raw))
	}
	return f.vars, f.problem
}

// octalMode gives a file's permission bits together with its setuid, setgid
// and sticky bits in their Unix octal places, so none of them slips past the
// 0600 check.
func octalMode(mode os.FileMode) uint32 {
	octal := uint32(mode.Perm())
	if mode&os.ModeSetuid != 0 {
		octal |= 0o4000
	}
	if mode&os.ModeSetgid != 0 {
		octal |= 0o2000
	}
	if mode&os.ModeSticky != 0 {
		octal |= 0o1000
	}
	return octal
}

func errnoText(err error) string {
	var errno syscall.Errno
	if errors.As(err, &errno) {
		return errno.Error()
	}
	return "unexpected error"
}

// parseEnvFile reads KEY=value lines. Blank lines and lines starting with #
// are skipped, a value is everything after the first = with surrounding space
// trimmed and one pair of matching quotes removed, and nothing is expanded.
// The first bad line refuses the whole file, and the problem names only the
// line number, since a malformed line may be a credential.
func parseEnvFile(content string) ([]envVar, string) {
	var vars []envVar
	index := map[string]int{}

	for number, line := range strings.Split(content, "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}

		name, value, found := strings.Cut(line, "=")
		name = strings.TrimSpace(name)
		if !found || !envNamePattern.MatchString(name) {
			return nil, fmt.Sprintf("line %d is not KEY=value", number+1)
		}
		value = unquote(strings.TrimSpace(value))
		if strings.ContainsRune(value, 0) {
			return nil, fmt.Sprintf("line %d has a NUL byte in its value", number+1)
		}

		if at, seen := index[name]; seen {
			vars[at].Value = value
			continue
		}
		index[name] = len(vars)
		vars = append(vars, envVar{Name: name, Value: value})
	}
	return vars, ""
}

func unquote(value string) string {
	if len(value) >= 2 && (value[0] == '"' || value[0] == '\'') && value[len(value)-1] == value[0] {
		return value[1 : len(value)-1]
	}
	return value
}

// statusEnvironment is what the `flight-rules mission status` command runs
// with. Env is the daemon's environment, with the gh login turned off unless
// that environment already gives the variable a value, and with the file's
// variables overriding both. SearchPath is the PATH value to find flight-rules
// in when the file sets one. Redactor replaces the file's values, other than
// PATH and those too short to redact, in what the command prints.
type statusEnvironment struct {
	Env        []string
	SearchPath string
	Redactor   redact.Replacer
}

// newStatusEnvironment never touches the daemon's own process environment. The
// only variable expanded is $PATH or ${PATH} inside the file's PATH, which
// stands for the PATH in base.
func newStatusEnvironment(base []string, vars []envVar) statusEnvironment {
	env := withGHLoginDefault(base)
	result := statusEnvironment{Env: env}
	if len(vars) == 0 {
		return result
	}

	basePath := ""
	for _, entry := range base {
		if value, ok := strings.CutPrefix(entry, "PATH="); ok {
			basePath = value
		}
	}

	var secrets []string
	for _, v := range vars {
		value := v.Value
		if v.Name == "PATH" {
			value = strings.NewReplacer("${PATH}", basePath, "$PATH", basePath).Replace(value)
			result.SearchPath = value
		} else {
			secrets = append(secrets, value)
		}
		env = append(env, v.Name+"="+value)
	}
	result.Env = env
	result.Redactor = redact.New(secrets)
	return result
}

// withGHLoginDefault copies base and, when base gives the variable no value,
// tells flight-rules not to use the gh login: the daemon runs unattended, so it
// uses the login of the person who owns the computer only when someone chooses
// that.
func withGHLoginDefault(base []string) []string {
	env := slices.Clone(base)
	hasValue := slices.ContainsFunc(env, func(entry string) bool {
		value, found := strings.CutPrefix(entry, ghLoginVariable+"=")
		return found && value != ""
	})
	if hasValue {
		return env
	}
	return append(env, ghLoginVariable+"=off")
}
