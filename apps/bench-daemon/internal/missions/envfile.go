package missions

import (
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"syscall"
	"time"
)

const (
	envFileName     = "bench-daemon.env"
	maxEnvFileBytes = 64 << 10
	minRedactedLen  = 6
	redactedMarker  = "[redacted]"
)

var envNamePattern = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*$`)

// ResolveEnvFilePath finds the daemon's opt-in environment file the way the
// hooks find their config: dash/bench-daemon.env inside the absolute
// XDG_CONFIG_HOME, else inside .config under home.
func ResolveEnvFilePath(getenv func(string) string, home string) string {
	if configHome := getenv("XDG_CONFIG_HOME"); strings.HasPrefix(configHome, "/") {
		return filepath.Join(configHome, "dash", envFileName)
	}
	return filepath.Join(home, ".config", "dash", envFileName)
}

type envVar struct {
	Name  string
	Value string
}

// envFile reads the opt-in environment file for the `flight-rules` commands.
// The file is opened without following a symlink and checked through the open
// descriptor, so what is checked is what is read. Its permissions and owner are
// checked on every read, since a chmod leaves the modification time alone; its
// contents are parsed again only when the modification time or size changes.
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

func (f *envFile) read(path string, log func(format string, args ...any)) []envVar {
	if path == "" {
		return nil
	}

	vars, problem := f.load(path)
	if problem != f.announced {
		f.announced = problem
		if problem != "" {
			log("ignoring mission status environment file %s: %s", path, problem)
		}
	}
	return vars
}

func (f *envFile) load(path string) ([]envVar, string) {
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
	if info.Mode().Perm()&^0o600 != 0 {
		f.cached = false
		return nil, fmt.Sprintf("its mode is %04o, broader than 0600", info.Mode().Perm())
	}
	stat, ok := info.Sys().(*syscall.Stat_t)
	if !ok || int(stat.Uid) != os.Geteuid() {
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
// with: the daemon's environment with the file's variables laid over it, the
// PATH to find flight-rules in when the file sets one, and the means to keep
// the file's values out of what the command prints.
type statusEnvironment struct {
	Env      []string
	FilePath string
	Redactor redactor
}

// newStatusEnvironment never touches the daemon's own process environment. The
// only variable expanded is $PATH or ${PATH} inside the file's PATH, which
// stands for the PATH in base.
func newStatusEnvironment(base []string, vars []envVar) statusEnvironment {
	result := statusEnvironment{Env: base}
	if len(vars) == 0 {
		return result
	}

	basePath := ""
	for _, entry := range base {
		if value, ok := strings.CutPrefix(entry, "PATH="); ok {
			basePath = value
		}
	}

	env := make([]string, len(base), len(base)+len(vars))
	copy(env, base)
	var secrets []string
	for _, v := range vars {
		value := v.Value
		if v.Name == "PATH" {
			value = strings.NewReplacer("${PATH}", basePath, "$PATH", basePath).Replace(value)
			result.FilePath = value
		} else {
			secrets = append(secrets, value)
		}
		env = append(env, v.Name+"="+value)
	}
	result.Env = env
	result.Redactor = newRedactor(secrets)
	return result
}

// redactor replaces the environment file's values in what a command printed
// before anything is logged or reported. Values shorter than minRedactedLen are
// left alone, because they cannot be credentials and replacing them would
// mangle ordinary output such as true or 1.
type redactor struct {
	replacer *strings.Replacer
}

func newRedactor(values []string) redactor {
	var kept []string
	longest := 0
	for _, value := range values {
		if len(value) < minRedactedLen {
			continue
		}
		kept = append(kept, value)
		longest = max(longest, len(value))
	}
	if len(kept) == 0 {
		return redactor{}
	}

	pairs := make([]string, 0, 2*len(kept))
	for length := longest; length >= minRedactedLen; length-- {
		for _, value := range kept {
			if len(value) == length {
				pairs = append(pairs, value, redactedMarker)
			}
		}
	}
	return redactor{replacer: strings.NewReplacer(pairs...)}
}

func (r redactor) redact(text string) string {
	if r.replacer == nil {
		return text
	}
	return r.replacer.Replace(text)
}
