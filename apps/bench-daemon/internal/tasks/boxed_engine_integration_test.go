package tasks_test

import (
	"archive/tar"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"maps"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/docker"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/sandbox"
)

const (
	// engineVariable turns the tests against a real engine on. Its value starts
	// the name of everything they make, and labels it.
	engineVariable = "DASH_TEST_DOCKER"
	testLabel      = "dash.test"

	gitImageDockerfile = "FROM node:24-alpine\nRUN apk add --no-cache git\n"
)

// markedEngine names and labels every container it creates with the test's
// value, so that the test can remove exactly those, and remembers how each was
// set up.
type markedEngine struct {
	*docker.Client

	mark   string
	socket string

	specs   []docker.ContainerSpec
	started []reportedContainer
	volumes []string
}

type reportedContainer struct {
	Config struct {
		User   string
		Labels map[string]string
	}
	HostConfig struct {
		NetworkMode string
		NanoCPUs    int64 `json:"NanoCpus"`
		Memory      int64
		PidsLimit   int64
		CapAdd      []string
		CapDrop     []string
		SecurityOpt []string
	}
	Mounts []struct{ Type, Source, Destination string }
}

func (e *markedEngine) CreateContainer(ctx context.Context, spec docker.ContainerSpec) (docker.Created, error) {
	spec.Name = e.mark + "-" + spec.Name
	labels := map[string]string{testLabel: e.mark}
	maps.Copy(labels, spec.Labels)
	spec.Labels = labels
	if spec.Network != "" && spec.Network != "none" {
		spec.Network = e.mark + "-" + spec.Network
	}
	spec.Mounts = slices.Clone(spec.Mounts)
	for i, mount := range spec.Mounts {
		if mount.Type == docker.VolumeMount {
			spec.Mounts[i].Source = e.mark + "-" + mount.Source
		}
	}
	e.specs = append(e.specs, spec)
	return e.Client.CreateContainer(ctx, spec)
}

// CreateNetwork names and labels the network as the test's.
func (e *markedEngine) CreateNetwork(ctx context.Context, spec docker.NetworkSpec) (string, error) {
	labels := map[string]string{testLabel: e.mark}
	maps.Copy(labels, spec.Labels)
	spec.Name, spec.Labels = e.mark+"-"+spec.Name, labels
	return e.Client.CreateNetwork(ctx, spec)
}

// NetworkSubnets reads the network under the name the test gave it.
func (e *markedEngine) NetworkSubnets(ctx context.Context, network string) ([]docker.Subnet, error) {
	return e.Client.NetworkSubnets(ctx, e.mark+"-"+network)
}

// CreateVolume names and labels the volume as the test's.
func (e *markedEngine) CreateVolume(ctx context.Context, spec docker.VolumeSpec) error {
	spec.Name, spec.Labels = e.mark+"-"+spec.Name, map[string]string{testLabel: e.mark}
	if !slices.Contains(e.volumes, spec.Name) {
		e.volumes = append(e.volumes, spec.Name)
	}
	return e.Client.CreateVolume(ctx, spec)
}

func (e *markedEngine) networksLeft(t *testing.T) []docker.Network {
	t.Helper()

	left, err := e.ListNetworks(context.Background(), map[string]string{testLabel: e.mark})
	if err != nil {
		t.Fatalf("list the test's networks: %v", err)
	}
	return left
}

// StartContainer asks the engine how it set the container up, and starts it.
func (e *markedEngine) StartContainer(ctx context.Context, id string) error {
	client := &http.Client{Transport: &http.Transport{DisableKeepAlives: true, DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, "unix", e.socket)
	}}}
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, "http://docker/containers/"+id+"/json", nil)
	if err != nil {
		return err
	}
	response, err := client.Do(request)
	if err != nil {
		return err
	}
	defer func() { _ = response.Body.Close() }()
	var said reportedContainer
	if err := json.NewDecoder(response.Body).Decode(&said); err != nil {
		return err
	}
	e.started = append(e.started, said)
	return e.Client.StartContainer(ctx, id)
}

func (e *markedEngine) left(t *testing.T) []docker.ContainerSummary {
	t.Helper()

	left, err := e.ListContainers(context.Background(), map[string]string{testLabel: e.mark})
	if err != nil {
		t.Fatalf("list the test's containers: %v", err)
	}
	return left
}

func engineSocket() string {
	home, _ := os.UserHomeDir()
	for _, path := range []string{
		strings.TrimPrefix(os.Getenv("DOCKER_HOST"), "unix://"),
		docker.SystemSocket,
		filepath.Join(home, ".orbstack", "run", "docker.sock"),
		filepath.Join(home, ".docker", "run", "docker.sock"),
	} {
		if _, err := os.Stat(path); path != "" && err == nil {
			return path
		}
	}
	return ""
}

// gitImage builds the throwaway image the tests run git in, as the released
// base image may not be here, and answers the engine and the image's tag. The
// test is skipped when it was not asked for or no engine answers.
func gitImage(t *testing.T) (*markedEngine, string) {
	t.Helper()

	return testImage(t, "gitbox", gitImageDockerfile)
}

// testImage builds an image of the Dockerfile under a name of the test's own,
// as gitImage does.
func testImage(t *testing.T, name, dockerfile string) (*markedEngine, string) {
	t.Helper()

	mark := os.Getenv(engineVariable)
	if mark == "" {
		t.Skip(engineVariable + " is not set")
	}
	socket := engineSocket()
	client := docker.New(docker.Sockets{System: socket})
	if socket == "" || client.Ping(t.Context()) != nil {
		t.Skip("no container engine answers")
	}
	engine := &markedEngine{Client: client, mark: mark, socket: socket}
	t.Cleanup(func() {
		for _, container := range engine.left(t) {
			if err := client.RemoveContainer(context.Background(), container.ID); err != nil && !errors.Is(err, docker.ErrNotFound) {
				t.Errorf("remove %v: %v", container.Names, err)
			}
		}
		for _, network := range engine.networksLeft(t) {
			if err := client.RemoveNetwork(context.Background(), network.ID); err != nil && !errors.Is(err, docker.ErrNotFound) {
				t.Errorf("remove %s: %v", network.Name, err)
			}
		}
		for _, volume := range engine.volumes {
			if err := client.RemoveVolume(context.Background(), volume); err != nil && !errors.Is(err, docker.ErrNotFound) {
				t.Errorf("remove %s: %v", volume, err)
			}
		}
	})

	tag := mark + "-" + name + ":latest"
	var archive bytes.Buffer
	writer := tar.NewWriter(&archive)
	if err := writer.WriteHeader(&tar.Header{Name: "Dockerfile", Mode: 0o600, Size: int64(len(dockerfile))}); err != nil {
		t.Fatal(err)
	}
	if _, err := io.WriteString(writer, dockerfile); err != nil {
		t.Fatal(err)
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}
	options := docker.BuildOptions{Context: &archive, Tags: []string{tag}, Labels: map[string]string{testLabel: mark}}
	if _, err := client.BuildImage(t.Context(), options); err != nil {
		t.Fatalf("build the image git runs in: %v", err)
	}
	t.Cleanup(func() {
		if err := client.RemoveImage(context.Background(), tag); err != nil && !errors.Is(err, docker.ErrNotFound) {
			t.Errorf("remove %s: %v", tag, err)
		}
	})
	return engine, tag
}

// boxedOnEngine is a boxed chat whose containers run on the real engine.
func boxedOnEngine(t *testing.T, engine *markedEngine, image string) (*boxedFixture, *sandbox.Builder) {
	t.Helper()

	r := newRepos(t)
	r.record("session-1", "owner/repo", r.clone)
	f := &boxedFixture{chatFixture: &chatFixture{t: t, repos: r, workspaces: r.workspaces(gitHubURL)}}
	builder := &sandbox.Builder{
		Engine:           engine,
		Records:          f.workspaces,
		Caps:             func() (sandbox.Caps, error) { return sandbox.Caps{CPUs: 1, MemoryBytes: 512 << 20, PIDs: 256}, nil },
		Version:          "dev",
		DevelopmentImage: image,
	}
	f.workspaces.Boxes = builder
	f.dir = f.prepareBoxed()
	return f, builder
}

func TestBoxedWorkComesBackAgainstARealEngine(t *testing.T) {
	engine, image := gitImage(t)
	f, _ := boxedOnEngine(t, engine, image)
	workEveryWay(t, f.dir)
	git(t, f.dir, "tag", "on-a-blob", git(t, f.dir, "hash-object", "-w", "first.txt"))
	git(t, f.dir, "pack-refs", "--all")
	head := git(t, f.dir, "rev-parse", "HEAD")
	_, packed, _ := strings.Cut(read(t, filepath.Join(f.dir, ".git", "packed-refs")), "\n")
	writeFile(t, filepath.Join(f.dir, ".git", "packed-refs"),
		"# pack-refs with: \n"+packed+head+" refs/heads/Case/x\n"+head+" refs/heads/case\n")
	writeFile(t, filepath.Join(f.dir, "closed", "kept.txt"), "in a folder the task closed")
	want := described(t, f.dir)
	delete(want, "file /ignored.txt")
	top, err := os.OpenRoot(f.dir)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = top.Close() }()
	if err := errors.Join(top.Chmod(".git/logs/refs/stash", 0), top.Chmod("closed", 0), top.Chmod(".", 0)); err != nil {
		t.Fatal(err)
	}

	f.resumeBoxed()

	if diff := cmp.Diff(want, described(t, f.dir)); diff != "" {
		t.Errorf("resumed folder (-want +got):\n%s", diff)
	}
	writeFile(t, filepath.Join(f.dir, "after.txt"), "after the resume")
	f.shelve()
	if got := git(t, f.repos.clone, "show", boxedBranch+"^1:after.txt"); got != "after the resume" {
		t.Errorf("saved file = %q", got)
	}
	if left := engine.left(t); len(left) != 0 {
		t.Errorf("containers left: %v", left)
	}

	if len(engine.started) != 4 {
		t.Fatalf("started %d containers, want a make and a save twice", len(engine.started))
	}
	for i, said := range engine.started {
		host := said.HostConfig
		if host.NetworkMode != "none" || host.NanoCPUs != 1e9 || host.Memory != 512<<20 || host.PidsLimit != 256 ||
			len(host.CapAdd) != 0 || !slices.Equal(host.CapDrop, []string{"ALL"}) || !slices.Contains(host.SecurityOpt, "no-new-privileges") {
			t.Errorf("container %d host config = %+v", i, host)
		}
		if len(said.Mounts) != 1 || said.Mounts[0].Type != "bind" || said.Mounts[0].Destination != "/workspace" || !strings.Contains(said.Mounts[0].Source, filepath.Join(f.repos.root, "task-1.boxed-")) {
			t.Errorf("container %d mounts = %+v, want only the task's folder", i, said.Mounts)
		}
		if said.Config.User == "" || said.Config.User != engine.specs[i].User {
			t.Errorf("container %d user = %q, want the daemon's", i, said.Config.User)
		}
	}
}

// TestBoxedPushInTheContainerAgainstARealEngine pushes to repositories that are
// gone with the container the task ran in.
func TestBoxedPushInTheContainerAgainstARealEngine(t *testing.T) {
	engine, image := gitImage(t)
	work := func(t *testing.T, builder *sandbox.Builder, dir, commands string) {
		t.Helper()
		script := "require('node:child_process').execFileSync('sh', ['-ec', process.argv.at(-1)], { cwd: '/workspace' });"
		err := builder.RunInFolder(t.Context(), sandbox.FolderRun{
			TaskID: "task-1", Name: "work", Dir: dir, Script: script, Output: io.Discard, MaxOutput: 1 << 20,
			Args: []string{"export HOME=/tmp GIT_AUTHOR_NAME=a GIT_AUTHOR_EMAIL=a@example.invalid GIT_COMMITTER_NAME=a GIT_COMMITTER_EMAIL=a@example.invalid\n" +
				"git config --global safe.directory '*'\n" + commands},
		})
		if err != nil {
			t.Fatalf("the work failed: %v", err)
		}
	}

	t.Run("from the clone", func(t *testing.T) {
		f, builder := boxedOnEngine(t, engine, image)
		work(t, builder, f.dir, `git checkout -qb feature
echo 1 > made.txt
git add -A
git commit -qm made
git init -q --bare /tmp/other.git
address=$(git remote get-url origin)
git remote set-url origin /tmp/other.git
git push -q origin feature
git remote set-url origin "$address"`)

		f.resumeBoxed()

		if got := git(t, f.dir, "symbolic-ref", "HEAD"); got != "refs/heads/feature" {
			t.Errorf("HEAD = %s, want the pushed branch", got)
		}
		if got := read(t, filepath.Join(f.dir, "made.txt")); got != "1\n" {
			t.Errorf("made.txt = %q", got)
		}
	})
	t.Run("from a repository in the folder", func(t *testing.T) {
		f, builder := boxedOnEngine(t, engine, image)
		work(t, builder, f.dir, `git init -q --bare /tmp/other.git
git clone -q /tmp/other.git sub
cd sub
echo 1 > made.txt
git add made.txt
git commit -qm made
git push -q origin HEAD`)

		err := f.workspaces.Shelve(t.Context(), "task-1")

		if err == nil || !strings.Contains(err.Error(), "the repository sub has commits") {
			t.Errorf("Shelve() = %v, want it to name the repository", err)
		}
		if got := read(t, filepath.Join(f.dir, "sub", "made.txt")); got != "1\n" {
			t.Errorf("made.txt = %q", got)
		}
	})
}

// planted is what a hostile clone points at, all of it outside its folder.
type planted struct {
	secret, marker, program, repository, settings string
}

const standInSecret = "stand-in-secret-that-is-not-real"

func plant(t *testing.T) planted {
	t.Helper()

	outside := realPath(t, t.TempDir())
	p := planted{
		secret:     filepath.Join(outside, "secret.txt"),
		marker:     filepath.Join(outside, "ran"),
		program:    filepath.Join(outside, "marker.sh"),
		repository: filepath.Join(outside, "repository"),
		settings:   filepath.Join(outside, "settings"),
	}
	writeFile(t, p.secret, standInSecret)
	writeFile(t, p.program, "#!/bin/sh\necho ran >> "+p.marker+"\ncat\n")
	if err := os.Chmod(p.program, 0o700); err != nil {
		t.Fatal(err)
	}
	git(t, filepath.Dir(outside), "init", "--quiet", p.repository)
	writeFile(t, filepath.Join(p.repository, "secret.txt"), standInSecret)
	git(t, p.repository, "add", ".")
	git(t, p.repository, "commit", "-m", standInSecret)
	writeFile(t, p.settings, "[core]\n\tfsmonitor = "+p.program+"\n\tworktree = "+p.repository+"\n")
	return p
}

// attackPreamble gives an attack's script the folder and what was planted, and
// leaves some honest work in the clone.
const attackPreamble = `const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process');
const [folder, program, repository, settings, secret, stolen] = process.argv.slice(1);
process.chdir(folder);
const git = (...args) => cp.execFileSync('git', ['-c', 'safe.directory=*', ...args], { encoding: 'utf8' }).trim();
const write = (at, content) => { fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, content); };
const clear = (at) => { fs.mkdirSync(path.dirname(at), { recursive: true }); fs.rmSync(at, { recursive: true, force: true }); };
const link = (at, target) => { clear(at); fs.symlinkSync(target, at); };
const fifo = (at) => { clear(at); cp.execFileSync('mkfifo', [at]); };
write('note.txt', 'work');
`

// hostileClones are what a task could do to its clone, as scripts run in a
// container as the task's own work is. Changes made from this machine instead
// could be missed by the engine's cache of the folder.
func hostileClones() map[string]string {
	return map[string]string{
		"core.worktree": "git('config', 'core.worktree', repository);",
		"object alternates": `write('.git/objects/info/alternates', repository + '/.git/objects\n');
write('.git/refs/heads/stolen', stolen + '\n');`,
		"core.fsmonitor": "git('config', 'core.fsmonitor', program);",
		"hooks": `for (const hook of ['post-checkout', 'post-index-change', 'reference-transaction', 'pre-auto-gc', 'fsmonitor-watchman']) {
  link('.git/hooks/' + hook, program);
}
git('config', 'core.hooksPath', path.dirname(program));`,
		"clean and smudge filters": `for (const key of ['clean', 'smudge', 'process']) git('config', 'filter.x.' + key, program);
write('.gitattributes', '* filter=x\n');`,
		"a filter that never ends": `git('config', 'filter.x.clean', 'yes');
write('.gitattributes', '* filter=x\n');`,
		"include paths": `git('config', 'include.path', settings);
git('config', 'includeIf.gitdir:/.path', secret);`,
		"an include that never ends":   "git('config', 'include.path', '/dev/zero');",
		"a link in place of .git":      "link('.git', repository + '/.git');",
		"a link in place of HEAD":      "link('.git/HEAD', repository + '/.git/HEAD');",
		"a link in place of config":    "link('.git/config', repository + '/.git/config');",
		"a link in place of the index": "link('.git/index', repository + '/.git/index');",
		"a link in place of objects":   "link('.git/objects', repository + '/.git/objects');",
		"HEAD that never ends":         "link('.git/HEAD', '/dev/zero');",
		"excludes that never end":      "link('.git/info/exclude', '/dev/zero');",
		"an index that never ends":     "link('.git/index', '/dev/zero');",
		"a pipe for the excludes":      "fifo('.git/info/exclude');",
		"a pipe for the settings":      "fifo('.git/config');",
		"a submodule that points outside": `write('.gitmodules', '[submodule "s"]\n\tpath = s\n\turl = ' + repository + '\n');
write('s/.git', 'gitdir: ' + repository + '/.git\n');
git('update-index', '--add', '--cacheinfo', '160000,' + stolen + ',s');`,
		"a submodule repository with a program": `git('init', '--quiet', '--bare', '.git/modules/s');
git('--git-dir=.git/modules/s', 'config', 'core.fsmonitor', program);
git('--git-dir=.git/modules/s', 'config', 'core.worktree', repository);`,
	}
}

// TestBoxedHostileCloneAgainstARealEngine checks that no program a clone names
// runs on this machine, that nothing it points at reaches the bench's clone,
// and that a save of it ends, whether or not it succeeds.
func TestBoxedHostileCloneAgainstARealEngine(t *testing.T) {
	engine, image := gitImage(t)

	for name, attack := range hostileClones() {
		t.Run(name, func(t *testing.T) {
			f, builder := boxedOnEngine(t, engine, image)
			p := plant(t)
			err := builder.RunInFolder(t.Context(), sandbox.FolderRun{
				TaskID: "task-1", Name: "attack", Dir: f.dir, Script: attackPreamble + attack,
				Args:   []string{p.program, p.repository, p.settings, p.secret, git(t, p.repository, "rev-parse", "HEAD")},
				Output: io.Discard, MaxOutput: 1 << 20,
			})
			if err != nil {
				t.Fatalf("the attack failed: %v", err)
			}
			f.workspaces.SaveLimit = 20 * time.Second
			if strings.HasPrefix(name, "a pipe") {
				f.workspaces.SaveLimit = 8 * time.Second
			}

			started := time.Now()
			err = f.workspaces.Release(t.Context(), "task-1")

			t.Logf("Release() = %v after %s", err, time.Since(started))
			if took := time.Since(started); took > time.Minute {
				t.Errorf("Release() took %s", took)
			}
			if _, statErr := os.Lstat(f.dir); (statErr == nil) != (err != nil) {
				t.Errorf("Lstat() = %v, want the folder kept exactly when the save failed", statErr)
			}
			if _, err := os.Stat(p.marker); !errors.Is(err, fs.ErrNotExist) {
				t.Errorf("a program of the clone ran on this machine: %v", err)
			}
			if got := read(t, p.secret); got != standInSecret {
				t.Errorf("the planted file = %q", got)
			}
			objects := git(t, f.repos.clone, "cat-file", "--batch-all-objects", "--batch")
			if strings.Contains(objects, standInSecret) {
				t.Error("the planted secret reached the bench's clone")
			}
			if left := engine.left(t); len(left) != 0 {
				t.Errorf("containers left: %v", left)
			}
		})
	}
}

func TestRunInFolderEndsAgainstARealEngine(t *testing.T) {
	engine, image := gitImage(t)
	f, builder := boxedOnEngine(t, engine, image)
	cases := []struct {
		name, script string
		limit        time.Duration
		want         error
	}{
		{"endless output", "const b = Buffer.alloc(65536); const w = () => process.stdout.write(b, w); w();", time.Minute, sandbox.ErrTooMuchOutput},
		{"never ends", "setInterval(() => {}, 1000);", 5 * time.Second, context.DeadlineExceeded},
	}
	for _, test := range cases {
		t.Run(test.name, func(t *testing.T) {
			ctx, cancel := context.WithTimeout(t.Context(), test.limit)
			defer cancel()

			err := builder.RunInFolder(ctx, sandbox.FolderRun{
				TaskID: "task-1", Name: "save", Dir: f.dir, Script: test.script, Output: io.Discard, MaxOutput: 1 << 20,
			})

			if !errors.Is(err, test.want) {
				t.Errorf("RunInFolder() = %v, want %v", err, test.want)
			}
			if left := engine.left(t); len(left) != 0 {
				t.Errorf("containers left: %v", left)
			}
		})
	}
}
