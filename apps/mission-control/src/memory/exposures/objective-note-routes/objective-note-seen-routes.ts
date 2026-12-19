import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import {
  objectiveNotesParamsSchema,
  objectiveNotesSeenBodySchema,
} from '#src/memory/contracts/objective-note.ts';
import type { ObjectiveNotes } from '#src/memory/services/objective-notes/objective-notes.ts';
import { ObjectivesSignInRequiredError } from '#src/objectives/errors.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';

const objectiveNoteSeenRoutesPropsSchema = z.object({
  identity: z.custom<Pick<Identity, 'session'>>(),
  notes: z.custom<ObjectiveNotes>(),
});

/**
 * `POST /objectives/:id/notes/seen`: records that the signed-in person has seen the notes
 * Mission Control read at the `readAt` the listing gave, so a note received after that read stays
 * new. A write from a Dash web origin only; 401 without a session, 404 for an objective that is
 * not the person's, 400 for a missing or malformed `readAt`.
 */
export class ObjectiveNoteSeenRoutes {
  private readonly person: SignedInPerson;
  private readonly notes: ObjectiveNotes;

  constructor(props: z.input<typeof objectiveNoteSeenRoutesPropsSchema>) {
    const parsed = objectiveNoteSeenRoutesPropsSchema.parse(props);
    this.person = new SignedInPerson({ identity: parsed.identity });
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
          userId: await this.signedIn(request),
          objectiveId: request.params.id,
          readAt: new Date(request.body.readAt),
        });
        return reply.code(204).send();
      },
    );
  }

  private async signedIn(request: FastifyRequest): Promise<string> {
    const userId = await this.person.of(request);
    if (userId === null) {
      throw new ObjectivesSignInRequiredError();
    }
    return userId;
  }
}
