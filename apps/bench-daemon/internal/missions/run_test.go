package missions

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/redact"
)

const straddlingValue = "Q7!kz-L9#R4%W2$P8vN"

func assertNoFragment(t *testing.T, where, text, value string) {
	t.Helper()

	for start := range len(value) - 3 {
		if fragment := value[start : start+4]; strings.Contains(text, fragment) {
			t.Errorf("%s contains %q of the value", where, fragment)
			return
		}
	}
}

func TestRunStatusKeepsNoFragmentOfAValueAcrossTheStderrTailBoundary(t *testing.T) {
	dir := t.TempDir()
	environment := newStatusEnvironment(os.Environ(), []envVar{{Name: "GITHUB_TOKEN", Value: straddlingValue}})
	half := len(straddlingValue) / 2

	for after := keptStderrBytes - len(straddlingValue) - 2; after <= keptStderrBytes+len(straddlingValue)+2; after++ {
		script := fmt.Sprintf(
			"#!/bin/sh\nhead -c 3000 /dev/zero | tr '\\0' a >&2\nprintf %%s '%s' >&2\nprintf %%s '%s' >&2\nhead -c %d /dev/zero | tr '\\0' b >&2\nexit 1\n",
			straddlingValue[:half], straddlingValue[half:], after)
		path := filepath.Join(dir, "flight-rules")
		if err := os.WriteFile(path, []byte(script), 0o755); err != nil {
			t.Fatal(err)
		}

		result := runStatus(context.Background(), environment, path, Record{Kind: "epic", ID: "1", Cwd: dir}, 10*time.Second)

		where := fmt.Sprintf("stderr with %d bytes after the value", after)
		assertNoFragment(t, where, result.Stderr, straddlingValue)
		assertNoFragment(t, where+" as logged", stderrTail(result.Stderr), straddlingValue)
		if len(result.Stderr) > keptStderrBytes {
			t.Fatalf("%s is %d bytes, want at most %d", where, len(result.Stderr), keptStderrBytes)
		}
	}
}

func TestTailBufferKeepsNoFragmentOfAValueWrittenOneByteAtATime(t *testing.T) {
	for _, after := range []int{0, 5, 11, 17, keptStderrBytes, keptStderrBytes + 30} {
		buffer := tailBuffer{redactor: redact.New([]string{straddlingValue})}
		input := strings.Repeat("a", keptStderrBytes) + straddlingValue + strings.Repeat("b", after)
		for i := range len(input) {
			_, _ = buffer.Write([]byte{input[i]})
		}
		assertNoFragment(t, fmt.Sprintf("tail with %d bytes after the value", after), buffer.String(), straddlingValue)
	}
}
