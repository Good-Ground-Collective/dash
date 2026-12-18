import { readFile } from 'node:fs/promises';

import { z } from 'zod';

import { RealWait } from '#src/__tests__/support/real-wait/real-wait.js';

const sleepRecordPropsSchema = z.object({
  file: z.string().describe('The file the stub `sleep` appends to.'),
  launcherPids: z
    .custom<() => Set<number>>((value) => value instanceof Function)
    .describe('The process IDs of the tool launchers started so far.'),
});

/** One pause of a script: the stub `sleep`'s own process ID and the process ID of the script that called it. */
export interface Sleep {
  pid: number;
  parentPid: number;
}

/** What the stub `sleep` recorded, told apart by whether a tool launcher or a hook paused. */
export class SleepRecord {
  private readonly props: z.output<typeof sleepRecordPropsSchema>;

  constructor(props: z.input<typeof sleepRecordPropsSchema>) {
    this.props = sleepRecordPropsSchema.parse(props);
  }

  async all(): Promise<Sleep[]> {
    const text = await readFile(this.props.file, 'utf8').catch(() => '');
    return text
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => {
        const [pid, parentPid] = z
          .tuple([z.number(), z.number()])
          .parse(line.split(' ').map(Number));
        return { pid, parentPid };
      });
  }

  async ofLaunchers(): Promise<Sleep[]> {
    const launcherPids = this.props.launcherPids();
    return (await this.all()).filter((sleep) =>
      launcherPids.has(sleep.parentPid),
    );
  }

  /** Whether any script that is not a tool launcher has paused. */
  async hasHookPause(): Promise<boolean> {
    const launcherPids = this.props.launcherPids();
    return (await this.all()).some(
      (sleep) => !launcherPids.has(sleep.parentPid),
    );
  }

  /** Waits until `launchers` tool launchers have each paused to wait for an install. */
  async waitForLaunchersWaiting(launchers = 1): Promise<void> {
    await RealWait.until(async () => {
      const sleeps = await this.ofLaunchers();
      return new Set(sleeps.map((sleep) => sleep.parentPid)).size >= launchers;
    }, `${launchers} tool launchers to wait`);
  }

  /** Waits until a hook has paused to wait for an install that another process is running. */
  async waitForHookWaiting(): Promise<void> {
    await RealWait.until(() => this.hasHookPause(), 'a hook to wait');
  }

  /** Waits until the tool launchers have paused `count` times in all, which is `count` looks for an install. */
  async waitForLauncherPolls(count: number): Promise<void> {
    await RealWait.until(
      async () => (await this.launcherSleepPids()).length >= count,
      `${count} tool launcher polls`,
    );
  }

  /** The process IDs of the `sleep`s the tool launchers started, to check that none outlived its launcher. */
  async launcherSleepPids(): Promise<number[]> {
    return (await this.ofLaunchers()).map((sleep) => sleep.pid);
  }
}
