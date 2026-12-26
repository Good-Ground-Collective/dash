import { z } from 'zod';

import type { ViewerTimeZoneReader } from '#src/auth/repositories/viewer-time-zones/viewer-time-zone-reader.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import {
  objectiveAttentionParamsSchema,
  objectiveAttentionSchema,
} from '#src/objectives/contracts/objective-attention/objective-attention.ts';
import { ObjectivesSignInRequiredError } from '#src/objectives/errors.ts';
import type { ObjectiveDependencyReader } from '#src/objectives/repositories/objective-dependencies/objective-dependency-reader.ts';
import type { ObjectiveOverlayRepository } from '#src/objectives/repositories/objective-overlays/objective-overlay-repository.ts';
import type { ObjectiveRecordReader } from '#src/objectives/repositories/objective-records/objective-record-reader.ts';
import {
  type ObjectiveAttention,
  StoredObjectiveAttention,
} from '#src/objectives/services/objective-attention/objective-attention.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import { SignedInMember } from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

const objectiveAttentionRoutesPropsSchema = z.object({
  attention: z.custom<ObjectiveAttention>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

/**
 * `GET /objectives/:id/attention`, what is stuck in an objective of the person's active workspace.
 */
export class ObjectiveAttentionRoutes {
  private readonly attention: ObjectiveAttention;
  private readonly members: SignedInMember;

  constructor(props: z.input<typeof objectiveAttentionRoutesPropsSchema>) {
    const parsed = objectiveAttentionRoutesPropsSchema.parse(props);
    this.attention = parsed.attention;
    this.members = new SignedInMember(parsed);
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/objectives/:id/attention',
      {
        schema: {
          params: objectiveAttentionParamsSchema,
          response: { 200: objectiveAttentionSchema },
        },
      },
      async (request) => {
        const member = await this.members.inActiveWorkspace(request);
        if (member === null) {
          throw new ObjectivesSignInRequiredError();
        }
        return this.attention.read({
          ...member,
          id: request.params.id,
          now: new Date(),
        });
      },
    );
  }

  /** The route with attention read from what the module stores. */
  static on(props: {
    reader: Pick<ObjectiveRecordReader, 'recordsFor'>;
    overlays: Pick<ObjectiveOverlayRepository, 'listFor'>;
    dependencies: ObjectiveDependencyReader;
    timeZones: ViewerTimeZoneReader;
    identity: Pick<Identity, 'session'>;
    workspaces: Pick<WorkspaceRepository, 'membership'>;
  }): ObjectiveAttentionRoutes {
    return new ObjectiveAttentionRoutes({
      attention: new StoredObjectiveAttention({
        ...props,
        overlayRepository: props.overlays,
      }),
      identity: props.identity,
      workspaces: props.workspaces,
    });
  }
}
