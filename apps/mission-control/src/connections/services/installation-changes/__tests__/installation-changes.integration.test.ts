import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
  vi,
} from 'vitest';

import { DbosConnectionsFixture } from '#src/connections/__tests__/support/dbos-connections-fixture.ts';

const databaseUrl = inject('databaseUrl');
const settle = { timeout: 15_000, interval: 100 };
const fixture = new DbosConnectionsFixture();
const { harness } = fixture;

beforeAll(async () => {
  if (databaseUrl !== null) {
    await fixture.launch({
      databaseUrl,
      database: 'dash_test_installation_changes',
    });
  }
});

beforeEach(() => {
  harness.flow.readDelay.reset();
  harness.flow.deletedInstallations.clear();
});

afterAll(async () => {
  await fixture.stop();
});

class Delivery {
  static async unsuspend(props: {
    installationId: string;
    delivery: string;
  }): Promise<void> {
    await fixture.send({
      ...props,
      event: 'installation',
      action: 'unsuspend',
    });
  }

  static async suspend(props: {
    installationId: string;
    delivery: string;
  }): Promise<void> {
    await fixture.send({ ...props, event: 'installation', action: 'suspend' });
  }

  static async processedAll(deliveries: string[]): Promise<void> {
    await vi.waitFor(async () => {
      for (const delivery of deliveries) {
        expect(await fixture.processed(delivery)).toHaveLength(1);
      }
    }, settle);
  }
}

describe.skipIf(databaseUrl === null)(
  'Changes to one installation on DBOS',
  () => {
    it('reads and writes them one at a time', async () => {
      const { installationId } = await fixture.owned();
      harness.flow.readDelay.delayMilliseconds = 300;

      await Delivery.suspend({ installationId, delivery: 'race-suspend' });
      await Delivery.unsuspend({ installationId, delivery: 'race-unsuspend' });

      await Delivery.processedAll(['race-suspend', 'race-unsuspend']);
      expect(harness.flow.readDelay.mostConcurrent).toBe(1);
    }, 30_000);
  },
);

describe.skipIf(databaseUrl === null)(
  'Changes to different installations on DBOS',
  () => {
    it('are processed side by side', async () => {
      const first = await fixture.owned();
      const second = await fixture.owned();
      harness.flow.readDelay.delayMilliseconds = 1_000;

      await Delivery.unsuspend({
        installationId: first.installationId,
        delivery: 'side-1',
      });
      await Delivery.unsuspend({
        installationId: second.installationId,
        delivery: 'side-2',
      });

      await Delivery.processedAll(['side-1', 'side-2']);
      expect(harness.flow.readDelay.mostConcurrent).toBe(2);
    }, 30_000);
  },
);

describe.skipIf(databaseUrl === null)(
  'A change to an installation the provider no longer has on DBOS',
  () => {
    it('removes its connection', async () => {
      const { installationId } = await fixture.owned({ suspended: true });
      harness.flow.deletedInstallations.add(installationId);

      await Delivery.unsuspend({ installationId, delivery: 'gone-1' });

      await Delivery.processedAll(['gone-1']);
      expect(await fixture.connection(installationId)).toBeUndefined();
    }, 30_000);
  },
);
