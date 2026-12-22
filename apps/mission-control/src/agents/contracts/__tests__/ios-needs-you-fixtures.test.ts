import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  needsYouItemSchema,
  needsYouItemsSchema,
} from '#src/agents/contracts/needs-you-item.ts';
import { IosFixtureEnvironment } from '#src/agents/contracts/__tests__/support/ios-fixture-writing.config.ts';
import { IosFixtureWriter } from '#src/agents/contracts/__tests__/support/ios-fixture-writer.ts';
import { IosNeedsYouScenarios } from '#src/agents/contracts/__tests__/support/ios-needs-you-scenarios.ts';
import { questionClosedResponseSchema } from '#src/questions/errors.ts';

type JsonValue = z.infer<ReturnType<typeof z.json>>;

/** Every fixture the iOS app decodes, keyed by file name. */
class IosFixtureRun {
  static fixtures(): Map<string, JsonValue> {
    return new Map<string, JsonValue>([
      ['listing', z.json().parse(IosNeedsYouScenarios.listing())],
      ...IosNeedsYouScenarios.items().map(
        ({ name, item }): [string, JsonValue] => [name, z.json().parse(item)],
      ),
      ...IosNeedsYouScenarios.closedBodies().map(
        ({ name, body }): [string, JsonValue] => [name, z.json().parse(body)],
      ),
    ]);
  }
}

describe('iOS Needs you fixtures', () => {
  it.each(IosNeedsYouScenarios.items())(
    '$name is a valid Needs you item',
    ({ item }) => {
      expect(needsYouItemSchema.safeParse(item).success).toBe(true);
    },
  );

  it('lists every scenario in a valid envelope, newest first', () => {
    const listing = IosNeedsYouScenarios.listing();

    expect(needsYouItemsSchema.safeParse(listing).success).toBe(true);
    expect(listing.items).toHaveLength(IosNeedsYouScenarios.items().length);
  });

  it.each(IosNeedsYouScenarios.closedBodies())(
    '$name is a valid 409 body',
    ({ body }) => {
      expect(questionClosedResponseSchema.safeParse(body).success).toBe(true);
    },
  );

  it.runIf(IosFixtureEnvironment.writesFixtures())(
    'writes the golden fixtures for the iOS app',
    async () => {
      await IosFixtureWriter.replaceAll(IosFixtureRun.fixtures());
    },
  );
});
