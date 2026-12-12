package sampling

import (
	"github.com/Good-Ground-Collective/dash/apps/bench-daemon/internal/messageid"
	standards "github.com/Good-Ground-Collective/dash/packages/standards/go"
)

const schemaVersion = "1.0"

func (s *Sampler) infoMessage(payload standards.BenchInfoV1Payload) standards.BenchInfoV1 {
	return standards.BenchInfoV1{
		ID: messageid.New(), Kind: "bench.info", SchemaVersion: standards.BenchInfoV1Version,
		EmittedAt: s.now().UTC(), Payload: payload,
	}
}

func (s *Sampler) metricsMessage(payload standards.BenchMetricsV1Payload) standards.BenchMetricsV1 {
	return standards.BenchMetricsV1{
		ID: messageid.New(), Kind: "bench.metrics", SchemaVersion: schemaVersion,
		EmittedAt: s.now().UTC(), Payload: payload,
	}
}

func (s *Sampler) processesMessage(payload standards.BenchProcessesV1Payload) standards.BenchProcessesV1 {
	return standards.BenchProcessesV1{
		ID: messageid.New(), Kind: "bench.processes", SchemaVersion: schemaVersion,
		EmittedAt: s.now().UTC(), Payload: payload,
	}
}

func (s *Sampler) harnessesMessage(payload standards.BenchHarnessesV1Payload) standards.BenchHarnessesV1 {
	return standards.BenchHarnessesV1{
		ID: messageid.New(), Kind: "bench.harnesses", SchemaVersion: schemaVersion,
		EmittedAt: s.now().UTC(), Payload: payload,
	}
}
