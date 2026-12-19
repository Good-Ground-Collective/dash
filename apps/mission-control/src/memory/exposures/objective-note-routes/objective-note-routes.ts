import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import {
  objectiveNoteChangesSchema,
  objectiveNoteParamsSchema,
  objectiveNoteSchema,
  objectiveNotesParamsSchema,
  objectiveNotesResponseSchema,
} from '#src/memory/contracts/objective-note.ts';
import { ObjectiveNoteSeenRoutes } from '#src/memory/exposures/objective-note-routes/objective-note-seen-routes.ts';
import type { ObjectiveNotes } from '#src/memory/services/objective-notes/objective-notes.ts';
import { ObjectivesSignInRequiredError } from '#src/objectives/errors.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';

const objectiveNoteRoutesPropsSchema = z.object({
  identity: z.custom<Pick<Identity, 'session'>>(),
  notes: z.custom<ObjectiveNotes>(),
});

/**
 * The notes of one of a signed-in person's objectives: `GET /objectives/:id/notes` lists them,
 * `PATCH` and `DELETE /objectives/:id/notes/:noteId` change and remove one, and
 * `POST /objectives/:id/notes/seen` records that the person has seen the notes read at the
 * `readAt` the listing gave. Writes come from a Dash web origin only. Every address answers 401
 * without a session and 404 for an objective or note that is not the person's.
 */
export class ObjectiveNoteRoutes {
  private readonly person: SignedInPerson;
  private readonly notes: ObjectiveNotes;
  private readonly seen: ObjectiveNoteSeenRoutes;

  constructor(props: z.input<typeof objectiveNoteRoutesPropsSchema>) {
    const parsed = objectiveNoteRoutesPropsSchema.parse(props);
    this.person = new SignedInPerson({ identity: parsed.identity });
    this.notes = parsed.notes;
    this.seen = new ObjectiveNoteSeenRoutes(parsed);
  }

  register(app: ZodFastifyInstance): void {
    this.registerReading(app);
    this.registerChanges(app);
    this.seen.register(app);
  }

  private registerReading(app: ZodFastifyInstance): void {
    app.get(
      '/objectives/:id/notes',
      {
        schema: {
          params: objectiveNotesParamsSchema,
          response: { 200: objectiveNotesResponseSchema },
        },
      },
      async (request) =>
        this.notes.list({
          userId: await this.signedIn(request),
          objectiveId: request.params.id,
        }),
    );
  }

  private registerChanges(app: ZodFastifyInstance): void {
    app.patch(
      '/objectives/:id/notes/:noteId',
      {
        config: RouteWrites.browser(),
        schema: {
          params: objectiveNoteParamsSchema,
          body: objectiveNoteChangesSchema,
          response: { 200: objectiveNoteSchema },
        },
      },
      async (request) =>
        this.notes.edit({
          userId: await this.signedIn(request),
          objectiveId: request.params.id,
          noteId: request.params.noteId,
          changes: request.body,
        }),
    );

    app.delete(
      '/objectives/:id/notes/:noteId',
      {
        config: RouteWrites.browser(),
        schema: { params: objectiveNoteParamsSchema },
      },
      async (request, reply) => {
        await this.notes.delete({
          userId: await this.signedIn(request),
          objectiveId: request.params.id,
          noteId: request.params.noteId,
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
