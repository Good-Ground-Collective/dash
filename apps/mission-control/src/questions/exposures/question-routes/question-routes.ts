import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { questionReadSchema } from '#src/questions/contracts/question-read/question-read.ts';
import { QuestionSignInRequiredError } from '#src/questions/errors.ts';
import type { QuestionReading } from '#src/questions/services/question-reading/question-reading.ts';

const questionRoutesPropsSchema = z.object({
  reading: z.custom<QuestionReading>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
});

/**
 * `GET /api/needs-you/:id/question`, for a signed-in person: one question their agents asked, by
 * its question id, in whatever state it is in, so the page of a question that has closed can say
 * how it ended. A question that is not the person's answers 404 exactly as one that does not exist.
 */
export class QuestionRoutes {
  private readonly reading: QuestionReading;
  private readonly person: SignedInPerson;

  constructor(props: z.input<typeof questionRoutesPropsSchema>) {
    const parsed = questionRoutesPropsSchema.parse(props);
    this.reading = parsed.reading;
    this.person = new SignedInPerson({ identity: parsed.identity });
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/api/needs-you/:id/question',
      {
        schema: {
          params: z.object({ id: z.uuid() }),
          response: { 200: questionReadSchema },
        },
      },
      async (request) => {
        const userId = await this.person.of(request);
        if (userId === null) {
          throw new QuestionSignInRequiredError();
        }
        return this.reading.read({
          questionId: request.params.id,
          userId,
        });
      },
    );
  }
}
