package standards

import (
	"errors"
	"path/filepath"
	"strings"
	"testing"
)

func TestArtifactContentFileNamesTheHashBesideTheOutbox(t *testing.T) {
	hash := strings.Repeat("ab", 32)

	got, err := ArtifactContentFile("/state/s1", hash)
	if err != nil {
		t.Fatalf("ArtifactContentFile(%q) failed: %v", hash, err)
	}
	if want := filepath.Join("/state/s1", "artifacts", hash); got != want {
		t.Errorf("ArtifactContentFile(%q) = %q, want %q", hash, got, want)
	}
}

func TestArtifactContentFileRefusesAnythingButALowercaseSha256(t *testing.T) {
	for _, hash := range []string{"", "../x", strings.Repeat("AB", 32), strings.Repeat("a", 63), strings.Repeat("a", 65)} {
		if _, err := ArtifactContentFile("/state/s1", hash); !errors.Is(err, ErrInvalidMailboxID) {
			t.Errorf("ArtifactContentFile(%q) error = %v, want ErrInvalidMailboxID", hash, err)
		}
	}
}

func TestInboxFileAcceptsTheThreeNamesMissionControlGives(t *testing.T) {
	for _, name := range []string{"q-1.answer.json", "9a8b.v12.status.json", "c_3.comment.json"} {
		got, err := InboxFile("/state/s1", name)
		if err != nil {
			t.Errorf("InboxFile(%q) failed: %v", name, err)
			continue
		}
		if want := filepath.Join("/state/s1", "inbox", name); got != want {
			t.Errorf("InboxFile(%q) = %q, want %q", name, got, want)
		}
	}
}

func TestInboxFileRefusesOtherNames(t *testing.T) {
	for _, name := range []string{"", "../x.answer.json", "a/b.answer.json", "a.json", "a.status.json", "a.vx.status.json", "a.stop.json", ".a.answer.json", "a.answer.json.tmp"} {
		if _, err := InboxFile("/state/s1", name); !errors.Is(err, ErrInvalidMailboxID) {
			t.Errorf("InboxFile(%q) error = %v, want ErrInvalidMailboxID", name, err)
		}
	}
}
