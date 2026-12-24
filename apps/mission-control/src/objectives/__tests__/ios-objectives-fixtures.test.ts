import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { IosFixtureWritingConfig } from '#src/agents/contracts/__tests__/support/ios-fixture-writing.config.ts';
import { IosFixtureWriter } from '#src/agents/contracts/__tests__/support/ios-fixture-writer.ts';
import { IosMissionScenarios } from '#src/missions/__tests__/support/ios-mission-scenarios.ts';
import { objectiveMissionResponseSchema } from '#src/missions/contracts/objective-mission.ts';
import { IosObjectiveScenarios } from '#src/objectives/__tests__/support/ios-objective-scenarios.ts';
import { Served } from '#src/objectives/__tests__/support/served-objectives.ts';
import { objectiveDetailSchema } from '#src/objectives/contracts/objective-detail.ts';
import {
  objectiveResponseSchema,
  objectivesSchema,
} from '#src/objectives/contracts/objectives.ts';

type JsonValue = z.infer<ReturnType<typeof z.json>>;

/** Every golden file for the iOS app's objectives, keyed by file name: the bodies it decodes, and a JSON Schema of each wire contract, so that a field loosened in a way no scenario exercises still changes a committed file. */
class IosObjectiveFixtureRun {
  static async fixtures(): Promise<Map<string, JsonValue>> {
    const harness = await IosObjectiveScenarios.harness();
    const missions = await IosMissionScenarios.all();
    const bodies: [string, unknown][] = [
      ['objectives-list', await IosObjectiveScenarios.listing(harness)],
      ['objective-initiative', await IosObjectiveScenarios.initiative(harness)],
      ['objective-epic', await IosObjectiveScenarios.epic(harness)],
      [
        'objective-detail-initiative',
        await IosObjectiveScenarios.profile(harness, 'PVT_launch'),
      ],
      [
        'objective-detail-epic',
        await IosObjectiveScenarios.profile(harness, 'E1'),
      ],
      ...missions,
      ['objectives.schema', z.toJSONSchema(objectivesSchema)],
      ['objective.schema', z.toJSONSchema(objectiveResponseSchema)],
      ['objective-detail.schema', z.toJSONSchema(objectiveDetailSchema)],
      [
        'objective-mission.schema',
        z.toJSONSchema(objectiveMissionResponseSchema),
      ],
    ];
    return new Map(bodies.map(([name, body]) => [name, z.json().parse(body)]));
  }
}

Served.install();

describe('iOS objective and mission fixtures', () => {
  it('answers every scenario from the routes', async () => {
    const fixtures = await IosObjectiveFixtureRun.fixtures();

    expect(fixtures.get('mission-none')).toEqual({
      mission: null,
      missionChat: null,
    });
    expect(fixtures.get('mission-stop-expired')).toMatchObject({
      mission: { stop: { deliveredAt: null, expiredAt: expect.any(String) } },
    });
  });

  it.runIf(IosFixtureWritingConfig.writesFixtures())(
    'writes the golden fixtures for the iOS app',
    async () => {
      await IosFixtureWriter.replaceAll({
        feature: 'Objectives',
        fixtures: await IosObjectiveFixtureRun.fixtures(),
      });
    },
  );
});
