package selfupdate_test

import (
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
	asset := "bench-daemon-" + runtime.GOOS + "-" + runtime.GOARCH
	signer := mustSigner()
	manifest := releasetest.ChecksumsText(releasetest.Release{Tag: installerTag, Binaries: map[string]string{asset: installerPayload}})
	write(asset, installerPayload)
	write("checksums.txt", manifest)
	write("checksums.txt.sig", signer.Sign(releasetest.Namespace, []byte(manifest)))
	script, err := os.ReadFile("../../install.sh")
	if err != nil {
		t.Fatal(err)
	}
	write("install.sh", strings.Replace(string(script), selfupdate.PinnedKey(), signer.PublicKeyLine(), 1))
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
		name, occupied         string
		pinned, duringDownload bool
	}{
		{name: "fresh latest"},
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
			cmd := exec.CommandContext(t.Context(), "sh", filepath.Join(fixtures, "install.sh"))
			cmd.Env = append(os.Environ(), "PATH="+fixtures+":"+os.Getenv("PATH"), "FIXTURES="+fixtures,
				"BENCH_DAEMON_VERSION="+version, "BENCH_DAEMON_INSTALL_DIR="+dir,
				"APPEARS="+appears, "EXECUTION_MARKER="+marker, "REQUEST_LOG="+log)
			output, runErr := cmd.CombinedOutput()
			info, err := os.Lstat(target)
			if err != nil {
				t.Fatalf("installed path: %v\n%s", err, output)
			}
			if tc.occupied == "" {
				data, err := os.ReadFile(target)
				if runErr != nil || err != nil || string(data) != installerPayload || info.Mode().Perm() != 0755 {
					t.Fatalf("fresh install: run=%v read=%v contents=%q mode=%v\n%s", runErr, err, data, info.Mode(), output)
				}
			} else {
				if runErr == nil || !strings.Contains(string(output), "bench-daemon update") || !os.SameFile(original, info) {
					t.Fatalf("expected refusal preserving original destination: %v\n%s", runErr, output)
				}
				if tc.occupied == "directory" || tc.occupied == "dirlink" {
					entries, err := os.ReadDir(target)
					if err != nil || len(entries) != 0 {
						t.Fatalf("occupied directory contents = %v, %v; want empty", entries, err)
					}
				}
				if _, err := os.Stat(marker); !os.IsNotExist(err) {
					t.Fatalf("existing executable ran or marker unavailable: %v", err)
				}
				if !tc.duringDownload {
					if _, err := os.Stat(log); !os.IsNotExist(err) {
						t.Fatalf("expected refusal before any download: %v", err)
					}
				}
			}
			entries, err := os.ReadDir(dir)
			if err != nil || len(entries) != 1 {
				t.Fatalf("expected only bench-daemon after install: %v, %v", entries, err)
			}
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
	case "dirlink", "dangling":
		if kind == "dirlink" {
			if err := os.Mkdir(linkTarget, 0700); err != nil {
				t.Fatal(err)
			}
		}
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
