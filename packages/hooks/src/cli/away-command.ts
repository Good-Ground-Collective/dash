import { parseArgs } from 'node:util';

import { z } from 'zod';

import { HooksConfig } from '#src/config/hooks-config.js';
import { RelayConfig } from '#src/config/relay-config.js';
import {
  AwayUnknownError,
  AwayUsageError,
  MissionControlRefusedKeyError,
  MissionControlUnavailableError,
  RelayConfigExposedError,
  RelayConfigInvalidError,
  RelayNotConfiguredError,
} from '#src/errors.js';
import { CachedApiBaseResolver } from '#src/services/api-base-resolver/api-base-resolver.js';
import { FileHookLog } from '#src/services/hook-log/hook-log.js';
import { MissionControlMailbox } from '#src/services/mission-control-mailbox/mission-control-mailbox.js';
import type { PresenceState } from '#src/services/mission-control-mailbox/presence-reading.js';
import { PresenceFile } from '#src/services/presence-cache/presence-file.js';

const awayArgumentsSchema = z.enum(['on', 'off']).optional();

/**
 * `dash-hooks away [on|off]`: shows or sets the owner's "I'm away" flag in Mission Control with the
 * configured key. Setting calls `PUT .../presence` and then writes `away.json`, so the hooks see
 * the change at once. Showing asks Mission Control and falls back to `away.json` with its age
 * when Mission Control can't be reached. It exits 0 with the state on stdout, 3 on bad arguments,
 * and 1 with a one-line error on stderr for anything else: missing or invalid configuration, a
 * refused key, or Mission Control unreachable when setting. The key is never printed or logged.
 */
export class AwayCommand {
  static readonly EXIT_FAILED = 1;
  static readonly EXIT_BAD_ARGUMENTS = 3;

  static async main(args: readonly string[]): Promise<void> {
    try {
      const desired = AwayCommand.parse(args);
      const relayConfig = await RelayConfig.load();

      if (relayConfig === undefined) {
        throw new RelayNotConfiguredError({
          configPath: RelayConfig.configPath(),
        });
      }

      const config = HooksConfig.fromEnvironment();
      const mailbox = new MissionControlMailbox({
        config: await new CachedApiBaseResolver({ config }).resolveConfig(
          relayConfig,
        ),
        timeoutMs: 10_000,
      });
      const file = new PresenceFile({ config });

      if (desired === undefined) {
        await AwayCommand.show(mailbox, file);
      } else {
        await AwayCommand.set(mailbox, file, desired === 'on');
      }
    } catch (cause) {
      AwayCommand.fail(cause);
    }
  }

  private static async set(
    mailbox: MissionControlMailbox,
    file: PresenceFile,
    away: boolean,
  ): Promise<void> {
    const state = await mailbox.setPresence(away);

    await file.write({ ...state, fetchedAt: new Date().toISOString() });
    process.stdout.write(`${AwayCommand.describe(state)}\n`);
  }

  private static async show(
    mailbox: MissionControlMailbox,
    file: PresenceFile,
  ): Promise<void> {
    let state: PresenceState;

    try {
      state = await AwayCommand.current(mailbox);
    } catch (cause) {
      if (cause instanceof MissionControlRefusedKeyError) {
        throw cause;
      }

      const cached = await file.read();

      if (cached === undefined) {
        throw new AwayUnknownError({ cause });
      }
      process.stdout.write(
        `${AwayCommand.describe(cached)} (from the cache, ${AwayCommand.age(cached.fetchedAt, new Date())} old; Mission Control is unreachable)\n`,
      );
      return;
    }

    await file
      .write({ ...state, fetchedAt: new Date().toISOString() })
      .catch(() => undefined);
    process.stdout.write(`${AwayCommand.describe(state)}\n`);
  }

  private static async current(
    mailbox: MissionControlMailbox,
  ): Promise<PresenceState> {
    const reading = await mailbox.fetchPresence(undefined);

    if (reading.status === 'unchanged') {
      throw new MissionControlUnavailableError({
        detail: 'it answered 304 to a request with no ETag',
      });
    }
    return { away: reading.away, updatedAt: reading.updatedAt };
  }

  private static describe(state: PresenceState): string {
    const flag = state.away ? 'on' : 'off';

    return state.updatedAt === null
      ? `I'm away: ${flag}`
      : `I'm away: ${flag} (changed ${state.updatedAt})`;
  }

  private static age(since: string, now: Date): string {
    const seconds = Math.max(
      0,
      Math.round((now.getTime() - Date.parse(since)) / 1000),
    );

    if (Number.isNaN(seconds)) {
      return 'unknown age';
    }
    if (seconds < 60) {
      return `${seconds}s`;
    }
    if (seconds < 3600) {
      return `${Math.floor(seconds / 60)}m`;
    }
    if (seconds < 86_400) {
      return `${Math.floor(seconds / 3600)}h`;
    }
    return `${Math.floor(seconds / 86_400)}d`;
  }

  private static parse(args: readonly string[]): 'on' | 'off' | undefined {
    try {
      const { positionals } = parseArgs({
        args: args.slice(1),
        allowPositionals: true,
        options: {},
      });
      const parsed = awayArgumentsSchema.safeParse(positionals[0]);

      if (!parsed.success || positionals.length > 1) {
        throw new AwayUsageError();
      }
      return parsed.data;
    } catch {
      throw new AwayUsageError();
    }
  }

  private static fail(cause: unknown): void {
    if (cause instanceof AwayUsageError) {
      process.stderr.write(`${cause.message}\n`);
      process.exitCode = AwayCommand.EXIT_BAD_ARGUMENTS;
      return;
    }

    process.exitCode = AwayCommand.EXIT_FAILED;
    if (cause instanceof MissionControlRefusedKeyError) {
      process.stderr.write(
        `dash-hooks away: Mission Control answered ${cause.status} to the API key; check apiKey, apiUrl and reporterName\n`,
      );
      return;
    }
    if (
      cause instanceof RelayNotConfiguredError ||
      cause instanceof RelayConfigInvalidError ||
      cause instanceof RelayConfigExposedError ||
      cause instanceof AwayUnknownError
    ) {
      process.stderr.write(`dash-hooks away: ${cause.message}\n`);
      return;
    }
    if (cause instanceof MissionControlUnavailableError) {
      process.stderr.write(
        `dash-hooks away: Mission Control is unavailable: ${cause.detail}\n`,
      );
      return;
    }

    try {
      new FileHookLog({
        logPath: HooksConfig.fromEnvironment().logPath,
      }).failure({ event: 'away', cause, now: new Date() });
    } catch {
      process.stderr.write('dash-hooks away failed\n');
      return;
    }

    process.stderr.write('dash-hooks away failed; details are in hooks.log\n');
  }
}
