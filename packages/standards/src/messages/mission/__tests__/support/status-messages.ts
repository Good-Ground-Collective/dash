import { readFileSync } from 'node:fs';

import { z } from 'zod';

import {
  type MissionStatus,
  missionStatus,
} from '#src/messages/mission/mission-status.js';

export type Payload = MissionStatus['payload'];
export type Status = Payload['status'];
export type Item = Status['startable'][number];

/** Reads the shared fixtures and builds messages for the tests: a valid base with one part replaced. */
export class StatusMessages {
  static rawFixture(name: string): z.infer<typeof z.json> {
    const url = new URL(
      `../../../../../fixtures/mission.status.v1/valid/${name}.json`,
      import.meta.url,
    );

    return z.json().parse(JSON.parse(readFileSync(url, 'utf8')));
  }

  /** The status exactly as flight-rules printed it, before any reader parses it. */
  static rawStatus(name: string) {
    return z
      .object({
        payload: z.object({ status: z.record(z.string(), z.unknown()) }),
      })
      .parse(StatusMessages.rawFixture(name)).payload.status;
  }

  static fixture(name: string): MissionStatus {
    return missionStatus.schema.parse(StatusMessages.rawFixture(name));
  }

  static withPayload(changes: Partial<Payload>) {
    return {
      ...epic,
      payload: { ...epic.payload, ...changes },
    };
  }

  static withStatus(changes: Partial<Status>) {
    return StatusMessages.withPayload({
      status: { ...epic.payload.status, ...changes },
    });
  }

  static withItem(changes: Partial<Item>) {
    return StatusMessages.withStatus({
      startable: [{ ...item, ...changes }],
    });
  }

  static accepts(candidate: ReturnType<typeof StatusMessages.withPayload>) {
    return missionStatus.schema.safeParse(candidate).success;
  }

  static items(count: number) {
    return Array.from({ length: count }, () => item);
  }
}

export const epic = StatusMessages.fixture('epic-snapshot');
export const item: Item = epic.payload.status.startable[0]!;

export const { withPayload, withStatus, withItem, accepts, items } =
  StatusMessages;
