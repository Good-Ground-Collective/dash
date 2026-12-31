package standards

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"
)

// decoders maps each fixtures/<kind>.v<major> directory to the generated type
// that reads it. A schema without an entry here fails TestEverySchemaHasFixtures.
func decoders() map[string]func([]byte) (any, error) {
	return map[string]func([]byte) (any, error){
		"agent.answer.v1":            decode[AgentAnswerV1],
		"agent.artifact.v1":          decode[AgentArtifactV1],
		"agent.heartbeat.v1":         decode[AgentHeartbeatV1],
		"agent.question.v1":          decode[AgentQuestionV1],
		"agent.report.v1":            decode[AgentReportV1],
		"agent.stop.v1":              decode[AgentStopV1],
		"artifact.comment.v1":        decode[ArtifactCommentV1],
		"artifact.status.v1":         decode[ArtifactStatusV1],
		"bench.command-result.v2":    decode[BenchCommandResultV2],
		"bench.command.v1":           decode[BenchCommandV1],
		"bench.config.v1":            decode[BenchConfigV1],
		"bench.harnesses.v1":         decode[BenchHarnessesV1],
		"bench.info.v1":              decode[BenchInfoV1],
		"bench.metrics.v1":           decode[BenchMetricsV1],
		"bench.processes.v1":         decode[BenchProcessesV1],
		"example.ping.v1":            decode[ExamplePingV1],
		"mission.decision.v1":        decode[MissionDecisionV1],
		"mission.handoff.v1":         decode[MissionHandoffV1],
		"mission.observation.v1":     decode[MissionObservationV1],
		"mission.problem.v1":         decode[MissionProblemV1],
		"mission.status.v1":          decode[MissionStatusV1],
		"sandbox.service-reply.v1":   decode[SandboxServiceReplyV1],
		"sandbox.service-request.v1": decode[SandboxServiceRequestV1],
		"task.assigned.v1":           decode[TaskAssignedV1],
		"task.result.v1":             decode[TaskResultV1],
		"task.update.v1":             decode[TaskUpdateV1],
	}
}

// mailboxFixturesDirectory holds the path cases mailbox_test.go reads, not messages.
const mailboxFixturesDirectory = "mailbox"

// bodiesFixturesDirectory holds fixtures for body formats, which are documents and have no Go types.
const bodiesFixturesDirectory = "bodies"

// contractsFixturesDirectory holds fixtures for contracts, which are documents and have no generated Go types.
// stack_file_test.go reads the stack file's.
const contractsFixturesDirectory = "contracts"

// toolsFixturesDirectory holds fixtures for tools, which are inputs and outputs and have no Go types.
const toolsFixturesDirectory = "tools"

// localPathsFixturesDirectory holds the text cases mission_local_paths_test.go reads, not messages.
const localPathsFixturesDirectory = "local-paths"

// missionScopeKeysFixturesDirectory holds the key cases mission_scope_key_test.go reads, not messages.
const missionScopeKeysFixturesDirectory = "mission-scope-keys"

func decode[T any](data []byte) (any, error) {
	var message T
	err := json.Unmarshal(data, &message)

	return message, err
}

func TestEverySchemaHasFixtures(t *testing.T) {
	schemas, err := filepath.Glob(filepath.Join("..", "schemas", "*.json"))
	if err != nil {
		t.Fatal(err)
	}
	if len(schemas) == 0 {
		t.Fatal("no schemas found in ../schemas")
	}

	for _, schema := range schemas {
		name := strings.TrimSuffix(filepath.Base(schema), ".json")
		if _, ok := decoders()[name]; !ok {
			t.Errorf("%s has no decoder in fixtures_test.go", name)
		}
		if len(fixtureFiles(t, name, "valid")) == 0 {
			t.Errorf("%s has no fixtures in ../fixtures/%s/valid", name, name)
		}
	}
}

func TestFixtures(t *testing.T) {
	directories, err := os.ReadDir(filepath.Join("..", "fixtures"))
	if err != nil {
		t.Fatal(err)
	}

	skipped := []string{
		mailboxFixturesDirectory,
		bodiesFixturesDirectory,
		contractsFixturesDirectory,
		toolsFixturesDirectory,
		localPathsFixturesDirectory,
		missionScopeKeysFixturesDirectory,
	}

	for _, directory := range directories {
		name := directory.Name()
		if slices.Contains(skipped, name) {
			continue
		}
		decoder, ok := decoders()[name]
		if !ok {
			t.Errorf("../fixtures/%s has no decoder in fixtures_test.go", name)
			continue
		}

		for _, file := range fixtureFiles(t, name, "valid") {
			t.Run(name+"/valid/"+filepath.Base(file), func(t *testing.T) {
				data := readFile(t, file)
				message, err := decoder(data)
				if err != nil {
					t.Fatalf("rejected a valid message: %v", err)
				}
				assertKnownFieldsKept(t, data, message)
			})
		}

		for _, file := range fixtureFiles(t, name, "invalid") {
			t.Run(name+"/invalid/"+filepath.Base(file), func(t *testing.T) {
				if _, err := decoder(readFile(t, file)); err == nil {
					t.Fatal("accepted an invalid message")
				}
			})
		}
	}
}

// assertKnownFieldsKept checks that re-encoding the decoded message yields a
// subset of the original: known fields keep their values and unknown fields
// are dropped, as the Zod schemas do.
func assertKnownFieldsKept(t *testing.T, original []byte, message any) {
	t.Helper()

	encoded, err := json.Marshal(message)
	if err != nil {
		t.Fatal(err)
	}

	var want, got any
	if err := json.Unmarshal(original, &want); err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(encoded, &got); err != nil {
		t.Fatal(err)
	}
	if !isSubset(got, want) {
		t.Fatalf("re-encoded message %s is not a subset of the fixture %s", encoded, original)
	}
}

func isSubset(got, want any) bool {
	gotArray, gotIsArray := got.([]any)
	wantArray, wantIsArray := want.([]any)
	if gotIsArray && wantIsArray {
		if len(gotArray) != len(wantArray) {
			return false
		}
		for i := range gotArray {
			if !isSubset(gotArray[i], wantArray[i]) {
				return false
			}
		}

		return true
	}

	gotObject, gotIsObject := got.(map[string]any)
	wantObject, wantIsObject := want.(map[string]any)
	if !gotIsObject || !wantIsObject {
		return reflect.DeepEqual(got, want)
	}

	for key, value := range gotObject {
		wantValue, ok := wantObject[key]
		if !ok || !isSubset(value, wantValue) {
			return false
		}
	}

	return true
}

func fixtureFiles(t *testing.T, name, validity string) []string {
	t.Helper()

	files, err := filepath.Glob(filepath.Join("..", "fixtures", name, validity, "*.json"))
	if err != nil {
		t.Fatal(err)
	}

	return files
}

func readFile(t *testing.T, path string) []byte {
	t.Helper()

	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}

	return data
}
