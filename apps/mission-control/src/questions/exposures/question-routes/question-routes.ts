import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { questionReadSchema } from '#src/questions/contracts/question-read/question-read.ts';
import { QuestionSignInRequiredError } from '#src/questions/errors.ts';
import type { QuestionReading } from '#src/questions/services/question-reading/question-reading.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import { SignedInMember } from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

const questionRoutesPropsSchema = z.object({
  reading: z.custom<QuestionReading>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

/**
 * `GET /api/needs-you/:id/question`, for a signed-in person in their active workspace: one question
 * an agent of the workspace asked, by its question id, in whatever state it is in, so the page of a
 * question that has closed can say how it ended. Another workspace's question answers 404 exactly
 * as one that does not exist.
 */
export class QuestionRoutes {
  private readonly reading: QuestionReading;
  private readonly members: SignedInMember;

  constructor(props: z.input<typeof questionRoutesPropsSchema>) {
    const parsed = questionRoutesPropsSchema.parse(props);
    this.reading = parsed.reading;
    this.members = new SignedInMember(parsed);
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
        const member = await this.members.inActiveWorkspace(request);
        if (member === null) {
          throw new QuestionSignInRequiredError();
        }
        return this.reading.read({
          questionId: request.params.id,
          userId: member.userId,
          workspaceId: member.workspaceId,
        });
      },
    );
  }
}
