package missions

import (
	"encoding/json"
	"fmt"
	"time"

	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/messageid"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

// envelope builds the mission.status message for a snapshot read from stdout. The
// snapshot is decoded into the generated struct, which drops fields the standards do not
// know and enforces the rest of the schema, and the finished message is decoded again as
// Mission Control reads it, so nothing is sent that would be refused. Local paths in its
// free text are replaced first, because the candidate clone paths flight-rules prints
// must not leave the machine. A snapshot taken over another scope than the record's is
// refused too, as Mission Control refuses it.
func envelope(record Record, stdout []byte, now time.Time) (standards.MissionStatusV1, error) {
	var status standards.MissionStatusV1PayloadStatus
	if err := json.Unmarshal(stdout, &status); err != nil {
		return standards.MissionStatusV1{}, fmt.Errorf("not a version 1 mission status: %w", err)
	}
	standards.RedactStatusLocalPaths(&status)
	if string(status.Scope.Kind) != record.Kind || status.Scope.ID != record.ID {
		return standards.MissionStatusV1{}, fmt.Errorf("status is for %s %s, not %s %s", status.Scope.Kind, status.Scope.ID, record.Kind, record.ID)
	}

	payload := standards.MissionStatusV1Payload{
		SessionID: record.SessionID,
		Harness:   record.Harness,
		Scope:     standards.MissionStatusV1PayloadScope{Kind: standards.MissionStatusV1PayloadScopeKind(record.Kind), ID: record.ID},
		Status:    status,
	}
	if record.Repository != "" {
		payload.Repository = &record.Repository
	}
	message := standards.MissionStatusV1{
		ID: messageid.New(), Kind: "mission.status", SchemaVersion: standards.MissionStatusV1Version,
		EmittedAt: now.UTC(), Payload: payload,
	}

	encoded, err := json.Marshal(message)
	if err != nil {
		return standards.MissionStatusV1{}, fmt.Errorf("encode the report: %w", err)
	}
	var checked standards.MissionStatusV1
	if err := json.Unmarshal(encoded, &checked); err != nil {
		return standards.MissionStatusV1{}, fmt.Errorf("the report would be refused: %w", err)
	}
	return message, nil
}
