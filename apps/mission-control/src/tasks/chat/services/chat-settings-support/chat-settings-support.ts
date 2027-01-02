import { z } from 'zod';

import type { Task } from '#src/tasks/contracts/task.ts';
import type { BenchCapabilities } from '#src/tasks/services/bench-capabilities/bench-capabilities.ts';

const reportedChatSettingsSupportPropsSchema = z.object({
  capabilities: z.custom<BenchCapabilities>(),
});

export interface ChatSettingsSupport {
  /** Whether the task's bench said in its latest `bench.info` that it takes chat settings. `false` once the bench was removed. */
  supportedByBenchOf(task: Task): Promise<boolean>;
}

export class ReportedChatSettingsSupport implements ChatSettingsSupport {
  private readonly capabilities: BenchCapabilities;

  constructor(props: z.input<typeof reportedChatSettingsSupportPropsSchema>) {
    this.capabilities =
      reportedChatSettingsSupportPropsSchema.parse(props).capabilities;
  }

  async supportedByBenchOf(task: Task): Promise<boolean> {
    const { benchId } = task;
    return (
      benchId !== null && (await this.capabilities.of({ benchId })).chatSettings
    );
  }
}
