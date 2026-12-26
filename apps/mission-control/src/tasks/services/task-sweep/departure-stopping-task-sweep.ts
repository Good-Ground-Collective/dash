import { z } from 'zod';

import type { DepartedStarterStop } from '#src/tasks/services/departed-starter-stop/departed-starter-stop.ts';
import type { TaskSweep } from '#src/tasks/services/task-sweep/task-sweep.ts';

const departureStoppingTaskSweepPropsSchema = z.object({
  departures: z.custom<DepartedStarterStop>(),
  sweep: z.custom<TaskSweep>(),
});

/**
 * Stops the work of departed people before the sweep runs, so their missions are not queued again.
 * A departure stops it at once; this catches what that missed, such as a task queued as its starter
 * left, or a process that died between the departure and the stop.
 */
export class DepartureStoppingTaskSweep implements TaskSweep {
  private readonly departures: DepartedStarterStop;
  private readonly sweep: TaskSweep;

  constructor(props: z.input<typeof departureStoppingTaskSweepPropsSchema>) {
    const parsed = departureStoppingTaskSweepPropsSchema.parse(props);
    this.departures = parsed.departures;
    this.sweep = parsed.sweep;
  }

  async run(props: { now: Date }): Promise<number> {
    const stopped = await this.departures.stop(props);
    return stopped + (await this.sweep.run(props));
  }
}
