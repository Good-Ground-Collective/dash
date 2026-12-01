import {
  type BenchState,
  benchStateSchema,
} from '#lib/api/benches/bench-state-contracts.ts';
import type { LiveEventDefinition } from '#lib/live/live-event-stream.ts';

/** The bench events on Mission Control's `/events`. */
export class BenchLiveEvents {
  /** A bench's whole state after a report of any kind, so it replaces what was held. */
  static readonly UPDATED: LiveEventDefinition<BenchState> = {
    name: 'bench.updated',
    schema: benchStateSchema,
  };
}
