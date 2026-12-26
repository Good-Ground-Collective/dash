import { z } from 'zod';

import type { LiveEvent } from '#src/live/contracts/live-event.ts';

const capturedWorkspaceAudiencePropsSchema = z.object({
  userId: z.uuid(),
  workspaceId: z
    .uuid()
    .nullable()
    .describe(
      'The workspace the person is acting in, null when they are in none',
    ),
});

/** Which events one person's stream receives: those of the workspace they were acting in when this was built, and those addressed to them that name that workspace or none. */
export class CapturedWorkspaceAudience {
  readonly workspaceId: string | null;
  private readonly userId: string;

  constructor(props: z.input<typeof capturedWorkspaceAudiencePropsSchema>) {
    const parsed = capturedWorkspaceAudiencePropsSchema.parse(props);
    this.userId = parsed.userId;
    this.workspaceId = parsed.workspaceId;
  }

  includes(event: LiveEvent): boolean {
    const { audience } = event;
    if (audience.kind === 'workspace') {
      return audience.workspaceId === this.workspaceId;
    }
    return (
      audience.userId === this.userId &&
      (audience.workspaceId === undefined ||
        audience.workspaceId === this.workspaceId)
    );
  }
}
