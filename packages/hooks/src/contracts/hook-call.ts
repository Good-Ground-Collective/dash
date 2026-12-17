import type { HookHarness } from '#src/contracts/hook-harness.js';

/** One `dash-hooks` invocation as the harness started it: the subcommand naming the event, the harness, and the hook's stdin. */
export interface HookCall {
  command: string | undefined;
  harness: HookHarness;
  stdin: string;
}
