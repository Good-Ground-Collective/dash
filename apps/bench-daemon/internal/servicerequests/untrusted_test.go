//go:build unix

package servicerequests_test

import (
	"errors"
	"os"
	"path/filepath"
	"slices"
	"syscall"
	"testing"
)

// outsideRequest makes a folder outside the mailbox that holds a request, under
// services as well, and answers the folder and the request's id.
func outsideRequest(t *testing.T, r *run) (string, string) {
	t.Helper()

	outside, id := t.TempDir(), r.nextID()
	if err := errors.Join(
		os.Mkdir(filepath.Join(outside, "services"), 0o700),
		os.WriteFile(filepath.Join(outside, id+".request.json"), []byte(envelope(id, "postgres")), 0o600),
		os.WriteFile(filepath.Join(outside, "services", id+".request.json"), []byte(envelope(id, "postgres")), 0o600),
	); err != nil {
		t.Fatal(err)
	}
	return outside, id
}

func TestLinkedFoldersAreNeverReadOrWritten(t *testing.T) {
	cases := []struct {
		name string
		link func(t *testing.T, r *run, outside string)
	}{
		{"a session folder", func(t *testing.T, r *run, outside string) {
			if err := os.Symlink(outside, filepath.Join(r.root, "linked")); err != nil {
				t.Fatal(err)
			}
		}},
		{"a services folder", func(t *testing.T, r *run, outside string) {
			r.makeFolder("linked")
			if err := os.Symlink(filepath.Join(outside, "services"), r.folderOf("linked")); err != nil {
				t.Fatal(err)
			}
		}},
		{"a services folder that stays inside the mailbox", func(t *testing.T, r *run, _ string) {
			r.makeFolder("linked")
			r.makeFolder("plain")
			id := r.nextID()
			if err := errors.Join(
				os.WriteFile(filepath.Join(r.root, "plain", id+".request.json"), []byte(envelope(id, "postgres")), 0o600),
				os.Symlink(filepath.Join("..", "plain"), r.folderOf("linked")),
			); err != nil {
				t.Fatal(err)
			}
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			r := newRun(t)
			outside, _ := outsideRequest(t, r)
			before := names(t, filepath.Join(outside, "services"))
			r.start()

			tc.link(t, r, outside)
			r.reply(r.ask("mysql"))
			r.reply(r.ask("mysql"))

			if got := names(t, filepath.Join(outside, "services")); !slices.Equal(got, before) {
				t.Errorf("outside = %v, want %v untouched", got, before)
			}
			if got := r.services.calls(); len(got) != 0 {
				t.Errorf("started %v, want nothing read through the link", got)
			}
		})
	}
}

func TestALinkOrAFIFOInPlaceOfARequestIsNeverOpened(t *testing.T) {
	cases := []struct {
		name  string
		plant func(t *testing.T, r *run, outside, id, path string)
	}{
		{"a link out of the mailbox", func(t *testing.T, _ *run, outside, id, path string) {
			if err := os.Symlink(filepath.Join(outside, id+".request.json"), path); err != nil {
				t.Fatal(err)
			}
		}},
		{"a FIFO", func(t *testing.T, _ *run, _, _, path string) {
			if err := syscall.Mkfifo(path, 0o600); err != nil {
				t.Fatal(err)
			}
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			r := newRun(t)
			outside, id := outsideRequest(t, r)
			r.start()

			tc.plant(t, r, outside, id, filepath.Join(r.folderOf(session), id+".request.json"))

			r.wantRefused(id, "invalid-request", "The request is not a service request the bench can read.")
			r.taken(id)
			if _, err := os.Stat(filepath.Join(outside, id+".request.json")); err != nil {
				t.Errorf("the file outside: %v", err)
			}
		})
	}
}

func TestALinkInPlaceOfAReplyIsReplaced(t *testing.T) {
	r := newRun(t)
	outside := filepath.Join(t.TempDir(), "victim")
	if err := os.WriteFile(outside, []byte("untouched"), 0o600); err != nil {
		t.Fatal(err)
	}
	release := make(chan struct{})
	r.services.add = held(release)
	r.start()
	id := r.ask("postgres")
	r.taken(id)
	if err := os.Symlink(outside, filepath.Join(r.folderOf(session), id+".reply.json")); err != nil {
		t.Fatal(err)
	}

	close(release)

	r.wantStarted(id, "postgres", 5432)
	if content, err := os.ReadFile(outside); err != nil || string(content) != "untouched" {
		t.Errorf("the file outside = %q, %v, want it untouched", content, err)
	}
}

func TestADirectoryNamedAsARequestBlocksNoOtherRequest(t *testing.T) {
	r := newRun(t)
	r.start()
	for i := range 25 {
		id := r.nextID()
		r.makeFolder(filepath.Join(session, "services", id+".request.json", string(rune('a'+i))))
	}

	r.reply(r.ask("mysql"))
}
