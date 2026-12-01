import { afterEach, describe, expect, it } from 'vitest';

import {
  adaId,
  graceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { ObjectivesHarness } from '#src/objectives/__tests__/support/objectives-harness.ts';

const running: ObjectivesHarness[] = [];

class Served {
  static harness(): ObjectivesHarness {
    const harness = new ObjectivesHarness();
    running.push(harness);
    return harness;
  }

  static async read(harness: ObjectivesHarness, userId: string) {
    return (await harness.start()).inject({
      url: '/objectives/settings',
      headers: ObjectivesHarness.cookie(userId),
    });
  }

  static async save(
    harness: ObjectivesHarness,
    userId: string,
    body: Partial<Readonly<Record<string, readonly string[] | string>>>,
  ) {
    return (await harness.start()).inject({
      method: 'PUT',
      url: '/objectives/settings',
      headers: {
        ...ObjectivesHarness.cookie(userId),
        'content-type': 'application/json',
      },
      payload: JSON.stringify(body),
    });
  }
}

const defaults = { show: [], priority: [], due: [], source: [] };

afterEach(async () => {
  await Promise.all(running.splice(0).map(async (harness) => harness.stop()));
});

describe('/objectives/settings', () => {
  it('answers the default filter to a person who never chose one', async () => {
    const response = await Served.read(Served.harness(), adaId);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(defaults);
  });

  it('saves a person’s filter and reads it back to them alone', async () => {
    const harness = Served.harness();
    const chosen = {
      show: ['parked'],
      priority: ['P1', 'P2'],
      due: ['overdue'],
      source: ['github'],
    };

    const saved = await Served.save(harness, adaId, chosen);

    expect(saved.json()).toEqual(chosen);
    expect((await Served.read(harness, adaId)).json()).toEqual(chosen);
    expect((await Served.read(harness, graceId)).json()).toEqual(defaults);
  });

  it('falls back to defaults for values it does not know', async () => {
    const saved = await Served.save(Served.harness(), adaId, {
      show: ['archived', 'done'],
      priority: 'P1',
      due: ['someday'],
    });

    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toEqual({ ...defaults, show: ['done'] });
  });

  it('needs a signed-in person to read or save', async () => {
    const app = await Served.harness().start();

    const read = await app.inject({ url: '/objectives/settings' });
    const save = await app.inject({
      method: 'PUT',
      url: '/objectives/settings',
      payload: {},
    });

    expect([read.statusCode, save.statusCode]).toEqual([401, 401]);
  });
});
