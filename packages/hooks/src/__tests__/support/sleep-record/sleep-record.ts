import { readFile } from 'node:fs/promises';

import { z } from 'zod';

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

  /** Every pause recorded. */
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

  /** The pauses of tool launchers. */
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
}
