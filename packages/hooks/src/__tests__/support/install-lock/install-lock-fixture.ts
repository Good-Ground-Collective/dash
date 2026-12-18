import { execFile } from 'node:child_process';
import { mkdir, readFile, stat, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

import { z } from 'zod';

import { RealWait } from '#src/__tests__/support/real-wait/real-wait.js';

const installLockFixturePropsSchema = z.object({
  pluginData: z.string().describe("The plugin's data directory."),
});

/** The plugin's `install.lock` as the scripts of this and of older plugin versions leave it, for tests to look at and to set up. */
export class InstallLockFixture {
  private readonly lock: string;
  private readonly installs: string;

  constructor(props: z.input<typeof installLockFixturePropsSchema>) {
    const { pluginData } = installLockFixturePropsSchema.parse(props);
    this.lock = path.join(pluginData, 'install.lock');
    this.installs = path.join(pluginData, 'installs');
  }

  async exists(): Promise<boolean> {
    return stat(this.lock).then(
      () => true,
      () => false,
    );
  }

  /** Waits until the lock names a holder other than the process that took it, and returns that holder's process ID. */
  async waitForOwnerOtherThan(takenBy: number): Promise<number> {
    return RealWait.untilFound(async () => {
      const text = await readFile(path.join(this.lock, 'owner'), 'utf8').catch(
        () => '',
      );
      const owner = Number(text.trim());
      return text === '' || owner === takenBy ? undefined : owner;
    }, 'the install to record its own process ID as the lock holder');
  }

  /** Leaves a lock whose holder has died, with a half-built staging folder beside the installs, as a killed install does. */
  async leaveHeldByDeadProcess(): Promise<void> {
    const { stdout } = await promisify(execFile)('/bin/sh', ['-c', 'echo $$']);
    await mkdir(this.lock, { recursive: true });
    await writeFile(path.join(this.lock, 'owner'), stdout);
    await mkdir(path.join(this.installs, '.staging-dead-1', 'node_modules'), {
      recursive: true,
    });
  }

  /** Leaves a lock that names this test process, which is alive, as the owner. Age it with `backdate` to make it older than ten minutes. */
  async leaveHeldByLiveProcess(): Promise<void> {
    await mkdir(this.lock, { recursive: true });
    await writeFile(path.join(this.lock, 'owner'), `${process.pid}\n`);
  }

  /** Backdates the lock `minutes` ago, past the ten-minute bound if `minutes` is more, whether or not its owner is alive. */
  async backdate(minutes: number): Promise<void> {
    const touchedAt = new Date(Date.now() - minutes * 60_000);
    await utimes(this.lock, touchedAt, touchedAt);
  }

  /** Waits until the lock directory is gone. */
  async waitUntilGone(): Promise<void> {
    await RealWait.until(
      async () => !(await this.exists()),
      'the install lock to be removed',
    );
  }

  /** Waits until no live process holds the lock: it is gone, names no process, or names one that has died. */
  async waitUntilNotHeldByLiveProcess(): Promise<void> {
    await RealWait.until(
      async () => !(await this.ownerIsAlive()),
      'the install lock to be released',
    );
  }

  /** Leaves an empty lock taken just now, as the scripts of older plugin versions do. */
  async leaveWithoutOwner(): Promise<void> {
    await mkdir(this.lock, { recursive: true });
  }

  private async ownerIsAlive(): Promise<boolean> {
    const text = await readFile(path.join(this.lock, 'owner'), 'utf8').catch(
      () => '',
    );
    const owner = Number(text.trim());
    if (!Number.isInteger(owner) || owner <= 0) {
      return false;
    }
    try {
      process.kill(owner, 0);
      return true;
    } catch (error) {
      return z.object({ code: z.literal('EPERM') }).safeParse(error).success;
    }
  }
}
