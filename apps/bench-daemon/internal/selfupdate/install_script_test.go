package selfupdate_test

import (
	"errors"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/releasetest"
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/selfupdate"
)

const installerTag = "bench-daemon-v0.2.0"
const installerPayload = "verified fixture binary"

func signedInstallerFixture(t *testing.T) string {
	t.Helper()
	fixtures := t.TempDir()

	write := func(name, content string) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(fixtures, name), []byte(content), 0700); err != nil {
			t.Fatal(err)
		}
	}
	platformAsset := "bench-daemon-" + runtime.GOOS + "-" + runtime.GOARCH
	installerSigner := mustSigner()
	manifest := releasetest.ChecksumsText(releasetest.Release{Tag: installerTag, Binaries: map[string]string{platformAsset: installerPayload}})
	write(platformAsset, installerPayload)
	write("checksums.txt", manifest)
	write("checksums.txt.sig", installerSigner.Sign(releasetest.Namespace, []byte(manifest)))

	script, err := os.ReadFile("../../install.sh")
	if err != nil {
		t.Fatal(err)
	}
	write("install.sh", strings.Replace(string(script), selfupdate.PinnedKey(), installerSigner.PublicKeyLine(), 1))

	write("curl", `#!/bin/sh
set -eu
echo request >> "$REQUEST_LOG"
if [ "$#" -eq 2 ]; then
  [ -z "$BENCH_DAEMON_VERSION" ] || exit 1
  echo '{"tag_name":"bench-daemon-v0.2.0"}'
  exit 0
fi
case $4 in
  */download/bench-daemon-v0.2.0/*) ;;
  *) exit 1 ;;
esac
if [ "${4##*/}" = checksums.txt.sig ] && [ -n "$APPEARS" ]; then
  mv "$APPEARS" "$BENCH_DAEMON_INSTALL_DIR/bench-daemon"
fi
cp "$FIXTURES/${4##*/}" "$3"
`)
	return fixtures
}

func TestInstallScriptPublishesOnlyToAnEmptyDestination(t *testing.T) {
	fixtures := signedInstallerFixture(t)

	for _, tc := range []struct {
		name, occupied                   string
		pinned, duringDownload, relative bool
	}{
		{name: "fresh latest"},
		{name: "fresh relative destination", relative: true},
		{name: "fresh explicit tag", pinned: true},
		{name: "existing executable", occupied: "file"},
		{name: "existing executable with explicit tag", occupied: "file", pinned: true},
		{name: "existing directory", occupied: "directory"},
		{name: "existing directory symlink", occupied: "dirlink"},
		{name: "existing dangling symlink", occupied: "dangling"},
		{name: "file appears during download", occupied: "file", duringDownload: true},
		{name: "directory appears during download", occupied: "directory", duringDownload: true},
		{name: "directory symlink appears during download", occupied: "dirlink", duringDownload: true},
		{name: "dangling symlink appears during download", occupied: "dangling", duringDownload: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			root := t.TempDir()
			dir := filepath.Join(root, "install here")
			target := filepath.Join(dir, "bench-daemon")
			marker := filepath.Join(root, "executed")
			log := filepath.Join(root, "requests")
			linkTarget := filepath.Join(root, "link-target")

			source := target
			appears := ""
			if tc.duringDownload {
				appears = filepath.Join(root, "pending")
				source = appears
			}

			var original os.FileInfo
			if tc.occupied != "" {
				if err := os.Mkdir(dir, 0700); err != nil {
					t.Fatal(err)
				}
				original = occupyInstallerTarget(t, tc.occupied, source, linkTarget)
			}

			version := ""
			if tc.pinned {
				version = installerTag
			}
			installDir := dir
			if tc.relative {
				installDir = filepath.Base(dir)
			}

			cmd := exec.CommandContext(t.Context(), "sh", filepath.Join(fixtures, "install.sh"))
			cmd.Dir = root
			cmd.Env = append(cmd.Environ(), "PATH="+fixtures+":"+os.Getenv("PATH"), "FIXTURES="+fixtures,
				"BENCH_DAEMON_VERSION="+version, "BENCH_DAEMON_INSTALL_DIR="+installDir,
				"APPEARS="+appears, "EXECUTION_MARKER="+marker, "REQUEST_LOG="+log)
			output, runErr := cmd.CombinedOutput()

			info, err := os.Lstat(target)
			if err != nil {
				t.Fatalf("installed path: %v\n%s", err, output)
			}
			if tc.occupied == "" {
				if runErr != nil {
					t.Fatalf("fresh install exited with %v, want success\n%s", runErr, output)
				}
				if want := "Installed " + target + "\n"; !strings.Contains(string(output), want) {
					t.Errorf("install output = %q, want line %q", output, want)
				}
				data, err := os.ReadFile(target)
				if err != nil {
					t.Fatalf("read installed binary: %v", err)
				}
				if string(data) != installerPayload {
					t.Errorf("binary contents = %q, want %q", data, installerPayload)
				}
				if got := info.Mode().Perm(); got != 0755 {
					t.Errorf("binary mode = %04o, want 0755", got)
				}
			} else {
				if runErr == nil {
					t.Errorf("installer exit = success, want refusal\n%s", output)
				}
				if !strings.Contains(string(output), "bench-daemon update") {
					t.Errorf("refusal = %q, want guidance to run bench-daemon update", output)
				}
				if !os.SameFile(original, info) {
					t.Errorf("destination was replaced, want the original filesystem entry")
				}
				if tc.occupied == "directory" || tc.occupied == "dirlink" {
					checkInstallerDirCount(t, target, 0)
				}
				if _, err := os.Stat(marker); !errors.Is(err, fs.ErrNotExist) {
					t.Errorf("execution marker stat = %v, want %v", err, fs.ErrNotExist)
				}
				if !tc.duringDownload {
					if _, err := os.Stat(log); !errors.Is(err, fs.ErrNotExist) {
						t.Errorf("request log stat = %v, want %v", err, fs.ErrNotExist)
					}
				}
			}
			checkInstallerDirCount(t, dir, 1)
		})
	}
}

func occupyInstallerTarget(t *testing.T, kind, source, linkTarget string) os.FileInfo {
	t.Helper()
	var err error
	switch kind {
	case "file":
		err = os.WriteFile(source, []byte("#!/bin/sh\ntouch \"$EXECUTION_MARKER\"\n"), 0700)
	case "directory":
		err = os.Mkdir(source, 0700)
	case "dirlink":
		if err := os.Mkdir(linkTarget, 0700); err != nil {
			t.Fatal(err)
		}
		err = os.Symlink(linkTarget, source)
	case "dangling":
		err = os.Symlink(linkTarget, source)
	}
	if err != nil {
		t.Fatal(err)
	}
	original, err := os.Lstat(source)
	if err != nil {
		t.Fatal(err)
	}
	return original
}

func checkInstallerDirCount(t *testing.T, path string, want int) {
	t.Helper()
	entries, err := os.ReadDir(path)
	if err != nil {
		t.Fatalf("read directory %s: %v", path, err)
	}
	if len(entries) != want {
		t.Errorf("%s contains %d entries %v, want %d", path, len(entries), entries, want)
	}
}

func TestInstallScriptCleansStagingAfterSignal(t *testing.T) {
	fixtures := t.TempDir()
	const interruptDownload = `#!/bin/sh
set -eu
echo partial > "$3"
kill -s "$INTERRUPT" "$PPID"
`
	if err := os.WriteFile(filepath.Join(fixtures, "curl"), []byte(interruptDownload), 0700); err != nil {
		t.Fatal(err)
	}
	shell, err := exec.LookPath("dash")
	if err != nil {
		shell = "sh"
	}

	for _, tc := range []struct {
		signal string
		code   int
	}{{"HUP", 129}, {"INT", 130}, {"TERM", 143}} {
		t.Run(tc.signal, func(t *testing.T) {
			dir := t.TempDir()
			cmd := exec.CommandContext(t.Context(), shell, "../../install.sh")
			cmd.Env = append(cmd.Environ(), "PATH="+fixtures+":"+os.Getenv("PATH"), "INTERRUPT="+tc.signal,
				"BENCH_DAEMON_VERSION="+installerTag, "BENCH_DAEMON_INSTALL_DIR="+dir)
			output, err := cmd.CombinedOutput()

			var exitErr *exec.ExitError
			if !errors.As(err, &exitErr) {
				t.Fatalf("interrupted install returned %v, want exit code %d\n%s", err, tc.code, output)
			}
			if got := exitErr.ExitCode(); got != tc.code {
				t.Errorf("interrupted install exit code = %d, want %d\n%s", got, tc.code, output)
			}
			checkInstallerDirCount(t, dir, 0)
		})
	}
}
