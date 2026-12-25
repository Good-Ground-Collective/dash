import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import {
  objectiveNotesParamsSchema,
  objectiveNotesSeenBodySchema,
} from '#src/memory/contracts/objective-note.ts';
import type { ObjectiveNotes } from '#src/memory/services/objective-notes/objective-notes.ts';
import { ObjectivesSignInRequiredError } from '#src/objectives/errors.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import {
  type ActiveMember,
  SignedInMember,
} from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

const objectiveNoteSeenRoutesPropsSchema = z.object({
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
  notes: z.custom<ObjectiveNotes>(),
});

/**
 * `POST /objectives/:id/notes/seen`: records that the signed-in person has seen the notes
 * Mission Control read at the `readAt` the listing gave, so a note received after that read stays
 * new. A write from a Dash web origin only; 401 without a session, 404 for an objective the
 * person's active workspace has not got, 400 for a missing or malformed `readAt`.
 */
export class ObjectiveNoteSeenRoutes {
  private readonly members: SignedInMember;
  private readonly notes: ObjectiveNotes;

  constructor(props: z.input<typeof objectiveNoteSeenRoutesPropsSchema>) {
    const parsed = objectiveNoteSeenRoutesPropsSchema.parse(props);
    this.members = new SignedInMember(parsed);
    this.notes = parsed.notes;
  }

  register(app: ZodFastifyInstance): void {
    app.post(
      '/objectives/:id/notes/seen',
      {
        config: RouteWrites.browser(),
        schema: {
          params: objectiveNotesParamsSchema,
          body: objectiveNotesSeenBodySchema,
        },
      },
      async (request, reply) => {
        await this.notes.markSeen({
          ...(await this.member(request)),
          objectiveId: request.params.id,
          readAt: new Date(request.body.readAt),
        });
        return reply.code(204).send();
      },
    );
  }

  private async member(request: FastifyRequest): Promise<ActiveMember> {
    const member = await this.members.inActiveWorkspace(request);
    if (member === null) {
      throw new ObjectivesSignInRequiredError();
    }
    return member;
  }
}
