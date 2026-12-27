import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  adaId,
  ConnectionsHarness,
  graceId,
} from '#src/connections/__tests__/support/connections-harness.ts';

const url = '/api/connections/github/link';

let harness: ConnectionsHarness;

beforeEach(async () => {
  harness = new ConnectionsHarness();
  await harness.start();
});

afterEach(async () => {
  await harness.stop();
});

/** What the person asks of the harness, and what it then holds. */
class Person {
  /** Unlinks as `userId`, or signed out. */
  static async unlinks(userId?: string) {
    const app = await harness.start();
    return app.inject({
      method: 'DELETE',
      url,
      headers: userId === undefined ? {} : ConnectionsHarness.cookie(userId),
    });
  }

  static linkOf(userId: string) {
    return harness.linkedAccounts.find({ provider: 'github', userId });
  }
}

describe(`DELETE ${url}`, () => {
  it('removes the signed-in person’s account only, and stops their runs', async () => {
    await harness.link({ userId: adaId });
    const hers = await Person.linkOf(adaId);
    await harness.linkedAccounts.save({ ...hers!, userId: graceId });

    const answer = await Person.unlinks(adaId);

    expect(answer.statusCode).toBe(204);
    await expect(Person.linkOf(adaId)).resolves.toBeNull();
    await expect(Person.linkOf(graceId)).resolves.not.toBeNull();
    expect(new Set(harness.unlinkedRuns.revoked)).toEqual(
      new Set([`link ${adaId}`]),
    );
  });

  it('answers 204 and stops nothing when nothing is linked', async () => {
    const answer = await Person.unlinks(adaId);

    expect(answer.statusCode).toBe(204);
    expect(harness.unlinkedRuns.revoked).toEqual([]);
  });

  it('answers 401 signed out', async () => {
    await harness.link({ userId: adaId });

    const answer = await Person.unlinks();

    expect(answer.statusCode).toBe(401);
    await expect(Person.linkOf(adaId)).resolves.not.toBeNull();
  });
});
