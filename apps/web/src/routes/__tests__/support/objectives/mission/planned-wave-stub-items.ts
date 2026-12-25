import type {
  StubMissionBuckets,
  StubMissionItem,
} from './mission-stub-items.ts';

/** The planned waves of the stub's epic and initiative missions, by ticket id. */
const plannedWaves = new Map(
  Object.entries({
    '40': 1,
    '42': 1,
    '44': 2,
    '45': 2,
    '46': 2,
    '47': 2,
    '48': 3,
    '100': 1,
    '104': 2,
    '105': 2,
    '106': 3,
    '107': 2,
    '108': 2,
    '110': 4,
    '120': 4,
    '130': 1,
    '770': 1,
  }),
);

/** A stub mission's buckets as a flight-rules that reports `plannedWave` sends them. */
export class PlannedWaveStubItems {
  static of(buckets: StubMissionBuckets): StubMissionBuckets {
    const planned = (items: StubMissionItem[]) =>
      items.map((item) => {
        const plannedWave = plannedWaves.get(item.ticket.id);
        return plannedWave === undefined ? item : { ...item, plannedWave };
      });
    return {
      startable: planned(buckets.startable),
      inFlight: planned(buckets.inFlight),
      mergeable: planned(buckets.mergeable),
      awaitingHuman: planned(buckets.awaitingHuman),
      blocked: planned(buckets.blocked),
      done: planned(buckets.done),
    };
  }
}
