import { readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { FakeIngest } from '#src/__tests__/support/fake-ingest.js';
import { StopEnvelope } from '#src/__tests__/support/fake-stops/stop-envelope.js';
import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { TestRelay } from '#src/__tests__/support/test-relay.js';
import { MissionControlRefusedKeyError } from '#src/errors.js';
import { FileHookLog } from '#src/services/hook-log/hook-log.js';
import { MissionControlMailbox } from '#src/services/mission-control-mailbox/mission-control-mailbox.js';
import { MailboxStopPoller } from '#src/services/stop-poller/stop-poller.js';

let state: ScratchState;
let ingest: FakeIngest;

beforeEach(async () => {
  state = new ScratchState();
  ingest = await FakeIngest.start();
});

afterEach(async () => {
  await ingest.stop();
  await state.remove();
});

class StopFixture {
  static readonly SESSION = 'session-a';

  static poller(): MailboxStopPoller {
    return new MailboxStopPoller({
      config: state.config,
      mailbox: new MissionControlMailbox({
        config: state.relayConfig(ingest.url),
      }),
      log: new FileHookLog({ logPath: state.config.relayLogPath }),
    });
  }
}

describe('MailboxStopPoller writing', () => {
  it('reports nothing handled when no stop is waiting', async () => {
    expect(await StopFixture.poller().pollOnce()).toBe(false);

    expect(ingest.stopsRoute.ackBatches).toEqual([]);
  });

  it('writes the stop under its envelope id with mode 0600 and no temporary file left, then acknowledges it', async () => {
    const mailbox = await state.createSession(StopFixture.SESSION);
    const stop = StopEnvelope.for(StopFixture.SESSION);
    ingest.stopsRoute.stops = [stop];

    expect(await StopFixture.poller().pollOnce()).toBe(true);

    const file = mailbox.stopFile(StopEnvelope.ID);
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual(stop);
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect(await readdir(mailbox.inboxDirectory)).toEqual([
      `${StopEnvelope.ID}.stop.json`,
    ]);
    expect(ingest.stopsRoute.ackBatches).toEqual([[StopEnvelope.ID]]);
  });

  it('neither writes nor acknowledges a stop for a session with no mailbox folder here', async () => {
    ingest.stopsRoute.stops = [StopEnvelope.for('session-elsewhere')];

    expect(await StopFixture.poller().pollOnce()).toBe(false);

    expect(ingest.stopsRoute.ackBatches).toEqual([]);
    expect(await TestRelay.exists(state.config.mailboxRoot)).toBe(false);
  });

  it('does not acknowledge a stop whose file could not be written, and delivers it on a later poll', async () => {
    const mailbox = await state.createSession(StopFixture.SESSION);
    await writeFile(mailbox.inboxDirectory, 'not a directory');
    ingest.stopsRoute.stops = [StopEnvelope.for(StopFixture.SESSION)];

    expect(await StopFixture.poller().pollOnce()).toBe(false);

    expect(ingest.stopsRoute.ackBatches).toEqual([]);
    expect(await state.relayLog()).toContain('Error');

    await rm(mailbox.inboxDirectory);
    await StopFixture.poller().pollOnce();

    expect(await TestRelay.exists(mailbox.stopFile(StopEnvelope.ID))).toBe(
      true,
    );
    expect(ingest.stopsRoute.ackBatches).toEqual([[StopEnvelope.ID]]);
  });
});

describe('MailboxStopPoller redelivery and refusal', () => {
  it('acknowledges again, without rewriting, a stop handed over after a lost acknowledgement', async () => {
    const mailbox = await state.createSession(StopFixture.SESSION);
    ingest.stopsRoute.stops = [StopEnvelope.for(StopFixture.SESSION)];
    await StopFixture.poller().pollOnce();
    ingest.stopsRoute.acked.length = 0;

    await StopFixture.poller().pollOnce();

    expect(ingest.stopsRoute.ackBatches).toEqual([
      [StopEnvelope.ID],
      [StopEnvelope.ID],
    ]);
    expect(await readdir(mailbox.inboxDirectory)).toEqual([
      `${StopEnvelope.ID}.stop.json`,
    ]);
  });

  it.each([401, 403] as const)(
    'throws the refused-key error on a %i',
    async (status) => {
      ingest.mode = 'refuse';
      ingest.refusalStatus = status;

      await expect(StopFixture.poller().pollOnce()).rejects.toBeInstanceOf(
        MissionControlRefusedKeyError,
      );
    },
  );
});
