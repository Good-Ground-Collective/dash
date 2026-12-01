package sampling

import (
	"crypto/rand"
	"fmt"

	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const schemaVersion = "1.0"

// newID makes a message id: a random version 4 UUID, unique per message.
func newID() string {
	var id [16]byte
	_, _ = rand.Read(id[:])
	id[6] = id[6]&0x0f | 0x40
	id[8] = id[8]&0x3f | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", id[0:4], id[4:6], id[6:8], id[8:10], id[10:])
}

func (s *Sampler) infoMessage(payload standards.BenchInfoV1Payload) standards.BenchInfoV1 {
	return standards.BenchInfoV1{
		ID: newID(), Kind: "bench.info", SchemaVersion: schemaVersion,
		EmittedAt: s.now().UTC(), Payload: payload,
	}
}

func (s *Sampler) metricsMessage(payload standards.BenchMetricsV1Payload) standards.BenchMetricsV1 {
	return standards.BenchMetricsV1{
		ID: newID(), Kind: "bench.metrics", SchemaVersion: schemaVersion,
		EmittedAt: s.now().UTC(), Payload: payload,
	}
}

func (s *Sampler) processesMessage(payload standards.BenchProcessesV1Payload) standards.BenchProcessesV1 {
	return standards.BenchProcessesV1{
		ID: newID(), Kind: "bench.processes", SchemaVersion: schemaVersion,
		EmittedAt: s.now().UTC(), Payload: payload,
	}
}

func (s *Sampler) harnessesMessage(payload standards.BenchHarnessesV1Payload) standards.BenchHarnessesV1 {
	return standards.BenchHarnessesV1{
		ID: newID(), Kind: "bench.harnesses", SchemaVersion: schemaVersion,
		EmittedAt: s.now().UTC(), Payload: payload,
	}
}
