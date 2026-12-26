import { afterEach, beforeEach, expect, vi } from 'vitest';

import {
  adaId,
  fixedNow,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { ObjectivesHarness } from '#src/objectives/__tests__/support/objectives-harness.ts';
import {
  type ObjectiveResponse,
  objectiveResponseSchema,
  type Objectives,
  objectivesSchema,
  type Overlay,
} from '#src/objectives/contracts/objectives.ts';
import { orphanedObjectivesSchema } from '#src/objectives/contracts/orphan-resolution.ts';

/** A request body as a client might send it, valid or not. */
export type SentBody = Readonly<
  Record<string, string | number | boolean | null>
>;

const running: ObjectivesHarness[] = [];

export class Served {
  static async synced(): Promise<ObjectivesHarness> {
    const harness = await new ObjectivesHarness().sync();
    running.push(harness);
    return harness;
  }

  static async objectives(
    harness: ObjectivesHarness,
    query = '',
    userId = adaId,
  ): Promise<Objectives> {
    const response = await (
      await harness.start()
    ).inject({
      url: `/objectives${query}`,
      headers: ObjectivesHarness.cookie(userId),
    });
    expect(response.statusCode).toBe(200);
    return objectivesSchema.parse(response.json());
  }

  static async objective(
    harness: ObjectivesHarness,
    id: string,
    userId = adaId,
  ) {
    return (await harness.start()).inject({
      url: `/objectives/${id}`,
      headers: ObjectivesHarness.cookie(userId),
    });
  }

  static async found(
    harness: ObjectivesHarness,
    id: string,
  ): Promise<ObjectiveResponse> {
    const response = await Served.objective(harness, id);
    expect(response.statusCode).toBe(200);
    return objectiveResponseSchema.parse(response.json());
  }

  static async detail(harness: ObjectivesHarness, id: string, userId = adaId) {
    return (await harness.start()).inject({
      url: `/objectives/${id}/detail`,
      headers: ObjectivesHarness.cookie(userId),
    });
  }

  static titles(objectives: Objectives): string[] {
    return objectives.initiatives.map(({ title }) => title);
  }

  static async patch(
    harness: ObjectivesHarness,
    id: string,
    payload: SentBody,
    userId = adaId,
  ) {
    return (await harness.start()).inject({
      method: 'PATCH',
      url: `/objectives/${id}/overlay`,
      headers: {
        ...ObjectivesHarness.cookie(userId),
        'content-type': 'application/json',
      },
      payload: JSON.stringify(payload),
    });
  }

  static async resolve(
    harness: ObjectivesHarness,
    nodeId: string,
    payload: SentBody,
    userId = adaId,
  ) {
    return (await harness.start()).inject({
      method: 'POST',
      url: `/objectives/orphans/${nodeId}/resolve`,
      headers: {
        ...ObjectivesHarness.cookie(userId),
        'content-type': 'application/json',
      },
      payload: JSON.stringify(payload),
    });
  }

  static async orphaned(harness: ObjectivesHarness, userId = adaId) {
    const response = await (
      await harness.start()
    ).inject({
      url: '/objectives/orphans',
      headers: ObjectivesHarness.cookie(userId),
    });
    expect(response.statusCode).toBe(200);
    return orphanedObjectivesSchema.parse(response.json()).orphans;
  }

  static async orphan(
    harness: ObjectivesHarness,
    overlay: Partial<Omit<Overlay, 'id'>> = { parked: true },
  ) {
    await harness.orphans.add({
      userId: adaId,
      nodeId: 'PVT_gone',
      title: 'Old roadmap',
      orphanedAt: fixedNow,
      overlay,
    });
  }

  /** Pins the clock for each test and stops the servers it started afterwards. */
  static install(): void {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'], now: fixedNow });
    });

    afterEach(async () => {
      await Promise.all(
        running.splice(0).map(async (harness) => harness.stop()),
      );
      vi.useRealTimers();
    });
  }
}
