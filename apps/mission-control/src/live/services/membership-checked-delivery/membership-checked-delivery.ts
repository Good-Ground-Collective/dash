import { z } from 'zod';

import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const membershipCheckedDeliveryPropsSchema = z.object({
  userId: z.uuid().describe('Whose stream the events go to'),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
  write: z.custom<(event: LiveEvent) => void>(),
  fail: z
    .custom<(error: Error) => void>()
    .describe('Called once, when a membership could not be read'),
});

/**
 * Writes one stream's events in the order they were published. A person event that names a
 * workspace is written only if the person is a member of it when its turn comes, so nothing of a
 * workspace reaches someone who has left it. Every other event is written without a check, at once
 * unless an earlier one is still waiting. When a membership can't be read, nothing more is written
 * and `fail` is called, so the stream can end and the client read again.
 */
export class MembershipCheckedDelivery {
  private readonly props: z.output<typeof membershipCheckedDeliveryPropsSchema>;
  private turn = Promise.resolve();
  private waiting = 0;
  private stopped = false;

  constructor(props: z.input<typeof membershipCheckedDeliveryPropsSchema>) {
    this.props = membershipCheckedDeliveryPropsSchema.parse(props);
  }

  deliver(event: LiveEvent): void {
    const workspaceId =
      event.audience.kind === 'person' ? event.audience.workspaceId : undefined;
    if (workspaceId === undefined && this.waiting === 0) {
      this.write(event);
      return;
    }

    this.waiting += 1;
    this.turn = this.turn.then(() => this.writeInTurn({ event, workspaceId }));
  }

  /** Nothing is written after this, not even an event whose check is under way. */
  stop(): void {
    this.stopped = true;
  }

  private async writeInTurn(props: {
    event: LiveEvent;
    workspaceId: string | undefined;
  }): Promise<void> {
    try {
      if (!this.stopped && (await this.reaches(props.workspaceId))) {
        this.write(props.event);
      }
    } catch (error) {
      if (!this.stopped) {
        this.stop();
        this.props.fail(
          error instanceof Error
            ? error
            : new Error('A membership read failed', { cause: error }),
        );
      }
    } finally {
      this.waiting -= 1;
    }
  }

  private async reaches(workspaceId: string | undefined): Promise<boolean> {
    if (workspaceId === undefined) {
      return true;
    }
    const { userId } = this.props;
    const membership = await this.props.workspaces.membership({
      userId,
      workspaceId,
    });
    return membership !== null;
  }

  private write(event: LiveEvent): void {
    if (!this.stopped) {
      this.props.write(event);
    }
  }
}
