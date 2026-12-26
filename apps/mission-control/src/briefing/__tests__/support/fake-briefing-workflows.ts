import type { BriefingRunning } from '#src/briefing/contracts/briefings.ts';
import type { BriefingOwner } from '#src/briefing/repositories/briefings/briefing-repository.ts';
import type { BriefingWorkflows } from '#src/briefing/services/briefing-workflows/briefing-workflows.ts';

/** Takes one run per person in each workspace and keeps it in flight until the test finishes it, as the queue does. */
export class FakeBriefingWorkflows implements BriefingWorkflows {
  readonly requests: (BriefingOwner & {
    trigger: 'scheduled' | 'manual';
  })[] = [];
  private readonly inFlight = new Map<string, BriefingRunning>();
  private nextRun = 1;

  async regenerate(
    props: BriefingOwner & { trigger: 'scheduled' | 'manual' },
  ): Promise<{ runId: string }> {
    this.requests.push(props);
    const existing = this.inFlight.get(this.keyOf(props));
    if (existing !== undefined) {
      return { runId: existing.runId };
    }
    const run = {
      runId: `run-${this.nextRun++}`,
      startedAt: '2026-11-27T09:00:00.000Z',
    };
    this.inFlight.set(this.keyOf(props), run);
    return { runId: run.runId };
  }

  async running(props: BriefingOwner): Promise<BriefingRunning | null> {
    return this.inFlight.get(this.keyOf(props)) ?? null;
  }

  registerWorkflows(): void {}

  async activate(): Promise<void> {}

  private keyOf(owner: BriefingOwner): string {
    return `${owner.workspaceId}/${owner.userId}`;
  }
}
