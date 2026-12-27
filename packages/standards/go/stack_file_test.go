package standards

import (
	"encoding/json"
	"errors"
	"path/filepath"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"
)

func stackFixtureDirectory() string {
	return filepath.Join("..", "fixtures", contractsFixturesDirectory, "stack-file.v1")
}

func stackFixtures(t *testing.T, validity string) []string {
	t.Helper()

	files, err := filepath.Glob(filepath.Join(stackFixtureDirectory(), validity, "*"))
	if err != nil {
		t.Fatal(err)
	}
	yamlFiles := slices.ContainsFunc(files, func(file string) bool { return filepath.Ext(file) == ".yaml" })
	jsonFiles := slices.ContainsFunc(files, func(file string) bool { return filepath.Ext(file) == ".json" })
	if !yamlFiles || !jsonFiles {
		t.Fatalf("want .json and .yaml fixtures in %s, got %v", validity, files)
	}

	return files
}

func stackProblems(t *testing.T, data string) []StackFileProblem {
	t.Helper()

	_, err := ReadStackFile([]byte(data))
	var refusal *StackFileError
	if !errors.As(err, &refusal) || len(refusal.Problems) == 0 {
		t.Fatalf("ReadStackFile(%.80q) error = %v, want a *StackFileError with problems", data, err)
	}

	return refusal.Problems
}

const oneService = "image: i\nservices:\n  default:\n    - name: s\n      image: i\n      port: 1\n"

func TestReadStackFileReadsValidFixtures(t *testing.T) {
	var yamlValues map[string]any
	if err := json.Unmarshal(readFile(t, filepath.Join(stackFixtureDirectory(), "yaml-values.json")), &yamlValues); err != nil {
		t.Fatal(err)
	}

	for _, file := range stackFixtures(t, "valid") {
		t.Run(filepath.Base(file), func(t *testing.T) {
			data := readFile(t, file)
			read, err := ReadStackFile(data)
			if err != nil {
				t.Fatalf("refused a valid file: %v", err)
			}
			if filepath.Ext(file) == ".json" {
				assertKnownFieldsKept(t, data, read)

				return
			}

			encoded, err := json.Marshal(read)
			if err != nil {
				t.Fatal(err)
			}
			var got any
			if err := json.Unmarshal(encoded, &got); err != nil {
				t.Fatal(err)
			}
			if want := yamlValues[filepath.Base(file)]; !reflect.DeepEqual(got, want) {
				t.Errorf("read %s, want %v", encoded, want)
			}
		})
	}
}

func TestReadStackFileRefusesInvalidFixtures(t *testing.T) {
	for _, file := range stackFixtures(t, "invalid") {
		t.Run(filepath.Base(file), func(t *testing.T) {
			stackProblems(t, string(readFile(t, file)))
		})
	}
}

func TestReadStackFileRefusesAFileOverTheSizeLimit(t *testing.T) {
	start := "image: node:24\n#"
	atLimit := start + strings.Repeat("a", StackFileMaxBytes-len(start))

	if _, err := ReadStackFile([]byte(atLimit)); err != nil {
		t.Fatalf("refused a file at the limit: %v", err)
	}
	want := []StackFileProblem{{Message: "The file is over 65536 bytes."}}
	if got := stackProblems(t, atLimit+"a"); !reflect.DeepEqual(got, want) {
		t.Errorf("problems = %v, want %v", got, want)
	}
}

func TestReadStackFileRefusesDeepNesting(t *testing.T) {
	for _, opening := range []string{"[", "{", "- ", "? ", "{a: "} {
		t.Run(opening, func(t *testing.T) {
			stackProblems(t, strings.Repeat(opening, 60_000/len(opening)))
		})
	}
}

func TestReadStackFileKeepsNamesAndValuesOutOfProblems(t *testing.T) {
	problems := stackProblems(t, oneService+"      env:\n        TOKEN: 12345\n        \"OTHER=hunter2\": x\n")

	paths := make([]string, len(problems))
	for i, problem := range problems {
		paths[i] = problem.Path
	}
	slices.Sort(paths)
	if want := []string{"services.default.0.env", "services.default.0.env.TOKEN"}; !slices.Equal(paths, want) {
		t.Errorf("paths = %v, want %v", paths, want)
	}
	for _, data := range []string{oneService + "      env: {\"OTHER=hunter2\": 12345}\n", "a: *hunter2\n"} {
		_, err := ReadStackFile([]byte(data))
		if err == nil || strings.Contains(err.Error(), "hunter2") || strings.Contains(err.Error(), "12345") {
			t.Errorf("ReadStackFile(%q) error = %v, want a refusal without the values", data, err)
		}
	}
}

func TestReadStackFileAnswersLongHostileTextInTime(t *testing.T) {
	read := func(t *testing.T, head, unit, tail string) {
		t.Helper()
		data := []byte(head + strings.Repeat(unit, (StackFileMaxBytes-len(head)-len(tail))/len(unit)) + tail)
		started := time.Now()
		_, _ = ReadStackFile(data)
		if took := time.Since(started); took > 5*time.Second {
			t.Errorf("%q after %q took %v", unit, head, took)
		}
	}

	for _, place := range [][2]string{{"", ""}, {"image: i\nx: {a ", "\n}\n"}, {"image: i\nx: \"", "\"\n"}} {
		for _, unit := range []string{"#", "# ", "#\n", " ", "[", "{", "? ", `\`, "...\n", "... "} {
			read(t, place[0], unit, place[1])
		}
	}
	for _, shape := range [][3]string{
		{"x: {k: a", `a:"`, "}"},
		{"x: [a", `:"`, "]"},
		{"x: [", `{a: b:"},`, "]"},
		{"x: [a", ` - "`, "]"},
		{"x: {", `a:"b,`, "}"},
		{"x: [a", "\n :\"", "]"},
	} {
		read(t, "image: i\n"+shape[0], shape[1], shape[2]+"\n")
	}
	for _, unit := range []string{"a", "a/", "./", "../", ".a/"} {
		read(t, "dockerfile: ", unit, "\\\n")
	}
}

func TestReadStackFileNamesNoKeyTheSchemaDoesNotKnow(t *testing.T) {
	inService := func(entry string) string {
		return "image: i\nservices: {default: [{name: s, image: i, port: 1, " + entry + "}]}\n"
	}
	for data, path := range map[string]string{
		inService(`env: {"a.hunter2": {a: 1, a: 2}}`):                "services.default.0.env",
		inService(`env: {hunter2-x: {a: 1, a: 2}}`):                  "services.default.0.env",
		inService(`env: {__proto__: {a: 1, a: 2}}`):                  "services.default.0.env",
		inService(`env: {TOKEN: {hunter2: 1, hunter2: 2}}`):          "services.default.0.env.TOKEN",
		inService(`hunter2: {a: 1, a: 2}`):                           "services.default.0",
		inService(`command: {12345: {a: 1, a: 2}}`):                  "services.default.0.command",
		"image: i\nhunter2: {a: 1, a: 2}\n":                          "",
		"image: i\nhunter2: 1\nhunter2: 2\n":                         "",
		"image: i\nenv: {hunter2: {a: 1, a: 2}}\n":                   "",
		"image: i\n\"\\e[31mhunter2\": {a: 1, a: 2}\n":               "",
		"image: i\n\"x\\nhunter2\": {a: 1, a: 2}\n":                  "",
		"image: i\n" + strings.Repeat("k", 400) + ": {a: 1, a: 2}\n": "",
	} {
		_, err := ReadStackFile([]byte(data))
		var refusal *StackFileError
		if !errors.As(err, &refusal) {
			t.Fatalf("ReadStackFile(%q) error = %v, want a *StackFileError", data, err)
		}
		want := []StackFileProblem{{Path: path, Message: "A mapping repeats a key."}}
		if !reflect.DeepEqual(refusal.Problems, want) {
			t.Errorf("ReadStackFile(%q) problems = %q, want %q", data, refusal.Problems, want)
		}
		if strings.Contains(err.Error(), "hunter2") || strings.Contains(err.Error(), "12345") {
			t.Errorf("ReadStackFile(%q) error = %q, holds the key", data, err)
		}
	}
}

func TestStackProblemPathIsBounded(t *testing.T) {
	long := []any{"services", "default", 0, "env", strings.Repeat("A", StackEnvNameMax)}

	if got := stackProblemPath(long); len(got) > StackProblemPathMax {
		t.Errorf("path length = %d", len(got))
	}
}

func TestReadStackFileBoundsItsProblems(t *testing.T) {
	entries := make([]string, 40)
	for i := range entries {
		entries[i] = "A" + strconv.Itoa(i) + ": 1"
	}

	if got := stackProblems(t, oneService+"      env: {"+strings.Join(entries, ", ")+"}\n"); len(got) != StackProblemsMax {
		t.Errorf("got %d problems, want %d", len(got), StackProblemsMax)
	}
}
