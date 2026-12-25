import type { FastifyReply } from 'fastify';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import {
  objectiveSyncCooldownSchema,
  objectiveSyncStartedSchema,
} from '#src/objectives/contracts/objective-sync.ts';
import { objectiveParamsSchema } from '#src/objectives/contracts/objectives.ts';
import {
  ObjectiveSyncCooldownError,
  ObjectivesSignInRequiredError,
} from '#src/objectives/errors.ts';
import { WindowObjectiveSyncCooldown } from '#src/objectives/services/objective-sync-now/objective-sync-cooldown.ts';
import {
  CooledObjectiveSyncNow,
  type ObjectiveSyncNow,
} from '#src/objectives/services/objective-sync-now/objective-sync-now.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import { SignedInMember } from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

const objectiveSyncRoutesPropsSchema = z.object({
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
  syncNow: z.custom<ObjectiveSyncNow>(),
});

/**
 * `POST /objectives/:id/sync`, which reads the objective's connection now and answers 202 before
 * the read ends.
 */
export class ObjectiveSyncRoutes {
  private readonly members: SignedInMember;
  private readonly syncNow: ObjectiveSyncNow;

  constructor(props: z.input<typeof objectiveSyncRoutesPropsSchema>) {
    const parsed = objectiveSyncRoutesPropsSchema.parse(props);
    this.members = new SignedInMember(parsed);
    this.syncNow = parsed.syncNow;
  }

  register(app: ZodFastifyInstance): void {
    app.post(
      '/objectives/:id/sync',
      {
        config: RouteWrites.browser(),
        schema: {
          params: objectiveParamsSchema,
          response: {
            202: objectiveSyncStartedSchema,
            429: objectiveSyncCooldownSchema,
          },
        },
        errorHandler: (error, _request, reply) =>
          ObjectiveSyncRoutes.refusal({ error, reply }),
      },
      async (request, reply) => {
        const member = await this.members.inActiveWorkspace(request);
        if (member === null) {
          throw new ObjectivesSignInRequiredError();
        }
        const started = await this.syncNow.start({
          userId: member.userId,
          workspaceId: member.workspaceId,
          objectiveId: request.params.id,
        });
        return await reply.code(202).send(started);
      },
    );
  }

  /** The route over the stored objectives, starting reads on `workflows` with a fresh cooldown. */
  static on(
    props: Pick<
      z.input<typeof objectiveSyncRoutesPropsSchema>,
      'identity' | 'workspaces'
    > &
      Omit<ConstructorParameters<typeof CooledObjectiveSyncNow>[0], 'cooldown'>,
  ): ObjectiveSyncRoutes {
    return new ObjectiveSyncRoutes({
      identity: props.identity,
      workspaces: props.workspaces,
      syncNow: new CooledObjectiveSyncNow({
        reader: props.reader,
        syncStates: props.syncStates,
        cooldown: new WindowObjectiveSyncCooldown(),
        workflows: props.workflows,
      }),
    });
  }

  /** Adds how long to wait to the cooldown refusal, which carries more than a message. */
  private static refusal(props: { error: unknown; reply: FastifyReply }) {
    const { error, reply } = props;
    if (!(error instanceof ObjectiveSyncCooldownError)) {
      throw error;
    }
    return reply
      .header('retry-after', String(error.retryAfterSeconds))
      .code(error.statusCode)
      .send({
        statusCode: error.statusCode,
        code: error.code,
        error: 'Too Many Requests',
        message: error.message,
        retryAfterSeconds: error.retryAfterSeconds,
      });
  }
}
