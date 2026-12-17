import { writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { HooksConfig } from '#src/config/hooks-config.js';
import { RelayConfig } from '#src/config/relay-config.js';
import { DeliveryRelay } from '#src/services/delivery-relay/delivery-relay.js';
import { FileHookLog } from '#src/services/hook-log/hook-log.js';
import { RelayHaltRecord } from '#src/services/relay-halt-record/relay-halt-record.js';

const relaySettings = {
  DASH_API_URL: 'http://127.0.0.1:9',
  DASH_API_KEY: 'dash_test-key',
  DASH_REPORTER_NAME: 'test-reporter',
};

let state: ScratchState;
let log: FileHookLog;

beforeEach(() => {
  state = new ScratchState();
  log = new FileHookLog({ logPath: state.config.logPath });
});

afterEach(async () => {
  await state.remove();
});

class Relays {
  static in(props: {
    config?: HooksConfig;
    environment?: Record<string, string>;
    event?: string;
  }): DeliveryRelay {
    return new DeliveryRelay({
      config: props.config ?? state.config,
      environment: {
        XDG_CONFIG_HOME: state.directory,
        ...props.environment,
      },
      log,
      event: props.event ?? 'mcp-relay',
    });
  }
}

describe('DeliveryRelay saying whether anything will deliver', () => {
  it('says nothing will when there is no bench daemon and no relay configuration', async () => {
    expect(await Relays.in({}).start()).toBe('unconfigured');
  });

  it('says something will when the bench daemon carries the mailbox, whatever the relay configuration', async () => {
    await state.installBenchService();

    expect(
      await Relays.in({
        environment: { ...relaySettings, DASH_API_KEY: 'not-a-dash-key' },
      }).start(),
    ).toBe(undefined);
  });

  it('says the key was refused when the relay is halted', async () => {
    await RelayHaltRecord.record({
      haltPath: state.config.relayHaltPath,
      fingerprint: new RelayConfig({
        apiUrl: relaySettings.DASH_API_URL,
        apiKey: relaySettings.DASH_API_KEY,
        reporterName: relaySettings.DASH_REPORTER_NAME,
      }).fingerprint,
      status: 401,
      now: new Date(),
    });

    expect(await Relays.in({ environment: relaySettings }).start()).toBe(
      'halted',
    );
  });

  it('says the configuration is invalid, and logs why', async () => {
    const reason = await Relays.in({
      environment: { ...relaySettings, DASH_API_KEY: 'not-a-dash-key' },
    }).start();

    expect(reason).toBe('invalid-configuration');
    expect(await state.log()).toMatch(
      /mcp-relay pid=\d+ RelayConfigInvalidError/,
    );
  });

  it('logs an invalid configuration under the event name its caller gave', async () => {
    await Relays.in({
      environment: { ...relaySettings, DASH_API_KEY: 'not-a-dash-key' },
      event: 'artifact',
    }).start();

    const logged = await state.log();
    expect(logged).toMatch(/artifact pid=\d+ RelayConfigInvalidError/);
    expect(logged).not.toMatch(/mcp-relay/);
  });

  it('says the relay could not be started when the state folder is unusable', async () => {
    const blocker = path.join(state.directory, 'blocker');
    await writeFile(blocker, 'a file where the state folder should be');

    expect(
      await Relays.in({
        config: new HooksConfig({
          stateDirectory: path.join(blocker, 'state'),
          mailboxRoot: state.config.mailboxRoot,
        }),
        environment: relaySettings,
      }).start(),
    ).toBe('relay-not-started');
  });
});
