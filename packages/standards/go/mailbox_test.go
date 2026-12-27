package standards

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"testing"
)

type mailboxCases struct {
	Roots []struct {
		Description string            `json:"description"`
		Env         map[string]string `json:"env"`
		Home        string            `json:"home"`
		Root        string            `json:"root"`
	} `json:"roots"`
	Stems []struct {
		SessionID string `json:"sessionId"`
		Stem      string `json:"stem"`
	} `json:"stems"`
	Sessions []struct {
		Env                   map[string]string `json:"env"`
		Home                  string            `json:"home"`
		SessionID             string            `json:"sessionId"`
		EnvelopeID            string            `json:"envelopeId"`
		QuestionID            string            `json:"questionId"`
		ArtifactID            string            `json:"artifactId"`
		ArtifactVersion       int               `json:"artifactVersion"`
		SHA256                string            `json:"sha256"`
		SessionDirectory      string            `json:"sessionDirectory"`
		OutboxFile            string            `json:"outboxFile"`
		AnswerFile            string            `json:"answerFile"`
		StopFile              string            `json:"stopFile"`
		CommentFile           string            `json:"commentFile"`
		StatusFile            string            `json:"statusFile"`
		RefusedArtifactFile   string            `json:"refusedArtifactFile"`
		NoteID                string            `json:"noteId"`
		RefusedNoteFile       string            `json:"refusedNoteFile"`
		ArtifactsDirectory    string            `json:"artifactsDirectory"`
		ArtifactFile          string            `json:"artifactFile"`
		SessionDescriptorFile string            `json:"sessionDescriptorFile"`
		RequestID             string            `json:"requestId"`
		ServicesDirectory     string            `json:"servicesDirectory"`
		ServiceRequestFile    string            `json:"serviceRequestFile"`
		ServiceReplyFile      string            `json:"serviceReplyFile"`
	} `json:"sessions"`
	Readers []struct {
		Env              map[string]string `json:"env"`
		Home             string            `json:"home"`
		Reader           string            `json:"reader"`
		ReadersDirectory string            `json:"readersDirectory"`
		ReaderFile       string            `json:"readerFile"`
	} `json:"readers"`
	InvalidReaders    []string `json:"invalidReaders"`
	InvalidRequestIDs []string `json:"invalidRequestIds"`
}

func loadMailboxCases(t *testing.T) mailboxCases {
	t.Helper()

	data, err := os.ReadFile(filepath.Join("..", "fixtures", "mailbox", "paths.json"))
	if err != nil {
		t.Fatal(err)
	}
	var cases mailboxCases
	if err := json.Unmarshal(data, &cases); err != nil {
		t.Fatal(err)
	}

	return cases
}

func lookup(env map[string]string) func(string) string {
	return func(name string) string { return env[name] }
}

func TestMailboxRoot(t *testing.T) {
	for _, c := range loadMailboxCases(t).Roots {
		t.Run(c.Description, func(t *testing.T) {
			got, err := MailboxRoot(lookup(c.Env), c.Home)
			if err != nil {
				t.Fatalf("MailboxRoot(%v, %q) failed: %v", c.Env, c.Home, err)
			}
			if got != c.Root {
				t.Errorf("MailboxRoot(%v, %q) = %q, want %q", c.Env, c.Home, got, c.Root)
			}
		})
	}
}

func TestMailboxRootWithoutAbsoluteHome(t *testing.T) {
	_, err := MailboxRoot(lookup(nil), "")
	if !errors.Is(err, ErrNoMailboxRoot) {
		t.Errorf("MailboxRoot(empty environment, no home) error = %v, want ErrNoMailboxRoot", err)
	}
}

func TestSessionStem(t *testing.T) {
	for _, c := range loadMailboxCases(t).Stems {
		t.Run(c.SessionID, func(t *testing.T) {
			if got := SessionStem(c.SessionID); got != c.Stem {
				t.Errorf("SessionStem(%q) = %q, want %q", c.SessionID, got, c.Stem)
			}
		})
	}
}

func TestSessionPaths(t *testing.T) {
	for _, c := range loadMailboxCases(t).Sessions {
		t.Run(c.SessionID, func(t *testing.T) {
			root, err := MailboxRoot(lookup(c.Env), c.Home)
			if err != nil {
				t.Fatal(err)
			}
			directory, err := SessionDirectory(root, c.SessionID)
			if err != nil {
				t.Fatal(err)
			}
			outbox, err := OutboxFile(directory, c.EnvelopeID)
			if err != nil {
				t.Fatal(err)
			}
			answer, err := AnswerFile(directory, c.QuestionID)
			if err != nil {
				t.Fatal(err)
			}

			stop, err := StopFile(directory, c.EnvelopeID)
			if err != nil {
				t.Fatal(err)
			}

			comment, err := CommentFile(directory, c.EnvelopeID)
			if err != nil {
				t.Fatal(err)
			}
			status, err := StatusFile(directory, c.ArtifactID, c.ArtifactVersion)
			if err != nil {
				t.Fatal(err)
			}
			refused, err := RefusedArtifactFile(directory, c.ArtifactID, c.ArtifactVersion)
			if err != nil {
				t.Fatal(err)
			}
			refusedNote, err := RefusedNoteFile(directory, c.NoteID)
			if err != nil {
				t.Fatal(err)
			}
			content, err := ArtifactContentFile(directory, c.SHA256)
			if err != nil {
				t.Fatal(err)
			}
			request, err := ServiceRequestFile(directory, c.RequestID)
			if err != nil {
				t.Fatal(err)
			}
			reply, err := ServiceReplyFile(directory, c.RequestID)
			if err != nil {
				t.Fatal(err)
			}
			if got := ServicesDirectory(directory); got != c.ServicesDirectory {
				t.Errorf("ServicesDirectory(%q) = %q, want %q", directory, got, c.ServicesDirectory)
			}
			if request != c.ServiceRequestFile {
				t.Errorf("ServiceRequestFile(%q, %q) = %q, want %q", directory, c.RequestID, request, c.ServiceRequestFile)
			}
			if reply != c.ServiceReplyFile {
				t.Errorf("ServiceReplyFile(%q, %q) = %q, want %q", directory, c.RequestID, reply, c.ServiceReplyFile)
			}
			if comment != c.CommentFile {
				t.Errorf("CommentFile(%q, %q) = %q, want %q", directory, c.EnvelopeID, comment, c.CommentFile)
			}
			if status != c.StatusFile {
				t.Errorf("StatusFile(%q, %q, %d) = %q, want %q", directory, c.ArtifactID, c.ArtifactVersion, status, c.StatusFile)
			}
			if refused != c.RefusedArtifactFile {
				t.Errorf("RefusedArtifactFile(%q, %q, %d) = %q, want %q", directory, c.ArtifactID, c.ArtifactVersion, refused, c.RefusedArtifactFile)
			}
			if refusedNote != c.RefusedNoteFile {
				t.Errorf("RefusedNoteFile(%q, %q) = %q, want %q", directory, c.NoteID, refusedNote, c.RefusedNoteFile)
			}
			if got := ArtifactsDirectory(directory); got != c.ArtifactsDirectory {
				t.Errorf("ArtifactsDirectory(%q) = %q, want %q", directory, got, c.ArtifactsDirectory)
			}
			if content != c.ArtifactFile {
				t.Errorf("ArtifactContentFile(%q, %q) = %q, want %q", directory, c.SHA256, content, c.ArtifactFile)
			}

			if directory != c.SessionDirectory {
				t.Errorf("SessionDirectory(%q, %q) = %q, want %q", root, c.SessionID, directory, c.SessionDirectory)
			}
			if outbox != c.OutboxFile {
				t.Errorf("OutboxFile(%q, %q) = %q, want %q", directory, c.EnvelopeID, outbox, c.OutboxFile)
			}
			if answer != c.AnswerFile {
				t.Errorf("AnswerFile(%q, %q) = %q, want %q", directory, c.QuestionID, answer, c.AnswerFile)
			}
			if stop != c.StopFile {
				t.Errorf("StopFile(%q, %q) = %q, want %q", directory, c.EnvelopeID, stop, c.StopFile)
			}
			if got := SessionDescriptorFile(directory); got != c.SessionDescriptorFile {
				t.Errorf("SessionDescriptorFile(%q) = %q, want %q", directory, got, c.SessionDescriptorFile)
			}
		})
	}
}

func TestReaderPaths(t *testing.T) {
	for _, c := range loadMailboxCases(t).Readers {
		t.Run(c.Reader, func(t *testing.T) {
			root, err := MailboxRoot(lookup(c.Env), c.Home)
			if err != nil {
				t.Fatal(err)
			}
			file, err := ReaderFile(root, c.Reader)
			if err != nil {
				t.Fatal(err)
			}
			if got := ReadersDirectory(root); got != c.ReadersDirectory {
				t.Errorf("ReadersDirectory(%q) = %q, want %q", root, got, c.ReadersDirectory)
			}
			if file != c.ReaderFile {
				t.Errorf("ReaderFile(%q, %q) = %q, want %q", root, c.Reader, file, c.ReaderFile)
			}
		})
	}
}

func TestReaderFileRefusesNamesThatCouldLeaveTheFolder(t *testing.T) {
	for _, reader := range loadMailboxCases(t).InvalidReaders {
		if _, err := ReaderFile("/state", reader); !errors.Is(err, ErrInvalidMailboxID) {
			t.Errorf("ReaderFile(%q) error = %v, want ErrInvalidMailboxID", reader, err)
		}
	}
}

func TestMailboxRefusesIDsThatCouldLeaveTheFolder(t *testing.T) {
	if _, err := SessionDirectory("/state", ""); !errors.Is(err, ErrInvalidMailboxID) {
		t.Errorf("SessionDirectory with an empty session id error = %v, want ErrInvalidMailboxID", err)
	}
	for _, id := range []string{"", "../escape", "a/b"} {
		if _, err := OutboxFile("/state/s", id); !errors.Is(err, ErrInvalidMailboxID) {
			t.Errorf("OutboxFile(%q) error = %v, want ErrInvalidMailboxID", id, err)
		}
		if _, err := AnswerFile("/state/s", id); !errors.Is(err, ErrInvalidMailboxID) {
			t.Errorf("AnswerFile(%q) error = %v, want ErrInvalidMailboxID", id, err)
		}
		if _, err := StopFile("/state/s", id); !errors.Is(err, ErrInvalidMailboxID) {
			t.Errorf("StopFile(%q) error = %v, want ErrInvalidMailboxID", id, err)
		}
		if _, err := CommentFile("/state/s", id); !errors.Is(err, ErrInvalidMailboxID) {
			t.Errorf("CommentFile(%q) error = %v, want ErrInvalidMailboxID", id, err)
		}
		if _, err := StatusFile("/state/s", id, 1); !errors.Is(err, ErrInvalidMailboxID) {
			t.Errorf("StatusFile(%q) error = %v, want ErrInvalidMailboxID", id, err)
		}
		if _, err := RefusedArtifactFile("/state/s", id, 1); !errors.Is(err, ErrInvalidMailboxID) {
			t.Errorf("RefusedArtifactFile(%q) error = %v, want ErrInvalidMailboxID", id, err)
		}
		if _, err := RefusedNoteFile("/state/s", id); !errors.Is(err, ErrInvalidMailboxID) {
			t.Errorf("RefusedNoteFile(%q) error = %v, want ErrInvalidMailboxID", id, err)
		}
		if _, err := ArtifactContentFile("/state/s", id); !errors.Is(err, ErrInvalidMailboxID) {
			t.Errorf("ArtifactContentFile(%q) error = %v, want ErrInvalidMailboxID", id, err)
		}
	}
	if _, err := StatusFile("/state/s", "a", 0); !errors.Is(err, ErrInvalidMailboxID) {
		t.Errorf("StatusFile with version 0 error = %v, want ErrInvalidMailboxID", err)
	}
	if _, err := RefusedArtifactFile("/state/s", "a", 0); !errors.Is(err, ErrInvalidMailboxID) {
		t.Errorf("RefusedArtifactFile with version 0 error = %v, want ErrInvalidMailboxID", err)
	}
}

func TestServiceFilesRefuseIDsThatCouldLeaveTheFolder(t *testing.T) {
	ids := loadMailboxCases(t).InvalidRequestIDs
	if len(ids) == 0 {
		t.Fatal("no invalid request ids in the fixtures")
	}
	for _, id := range ids {
		if _, err := ServiceRequestFile("/state/s", id); !errors.Is(err, ErrInvalidMailboxID) {
			t.Errorf("ServiceRequestFile(%q) error = %v, want ErrInvalidMailboxID", id, err)
		}
		if _, err := ServiceReplyFile("/state/s", id); !errors.Is(err, ErrInvalidMailboxID) {
			t.Errorf("ServiceReplyFile(%q) error = %v, want ErrInvalidMailboxID", id, err)
		}
	}
}
