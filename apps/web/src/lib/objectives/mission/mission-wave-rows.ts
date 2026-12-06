import type {
  BucketedItem,
  MissionWave,
} from '#lib/objectives/mission/mission-rows.ts';
import { MissionWording } from '#lib/objectives/mission/mission-wording.ts';

/** The waves of a mission's items: which are done, which is Now, and the rest Blocked. */
export class MissionWaveRows {
  static of(items: BucketedItem[]): MissionWave[] {
    const numbers = [...new Set(items.map(({ item }) => item.wave))].sort(
      (a, b) => a - b,
    );
    const open = numbers.filter((number) =>
      items.some(
        ({ bucket, item }) => item.wave === number && bucket !== 'done',
      ),
    );

    return numbers.map((number) => {
      const members = items.filter(({ item }) => item.wave === number);
      const standing = !open.includes(number)
        ? 'done'
        : number === open[0]
          ? 'now'
          : 'blocked';
      return {
        number,
        standing,
        label: MissionWording.standingLabel(standing),
        total: members.length,
        done: members.filter(({ bucket }) => bucket === 'done').length,
        merged: members.filter(
          ({ item }) => item.pr?.state.toLowerCase() === 'merged',
        ).length,
        inReview: members.filter(
          ({ bucket, item }) =>
            bucket !== 'done' && item.ticket.status === 'in-review',
        ).length,
      };
    });
  }
}
