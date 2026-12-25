import type { Identity } from '#src/auth/services/identity/identity.ts';
import { setupChecklistSchema } from '#src/onboarding/contracts/setup-checklist.ts';
import { SignInRequiredError } from '#src/onboarding/errors.ts';
import type { SetupChecklist } from '#src/onboarding/services/setup-checklist/setup-checklist.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import { SignedInMember } from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

/** `GET /onboarding/checklist`: the signed-in person's setup checklist in their active workspace, for home. */
export class ChecklistRoutes {
  private readonly checklist: SetupChecklist;
  private readonly members: SignedInMember;

  constructor(props: {
    checklist: SetupChecklist;
    identity: Pick<Identity, 'session'>;
    workspaces: Pick<WorkspaceRepository, 'membership'>;
  }) {
    this.checklist = props.checklist;
    this.members = new SignedInMember({
      identity: props.identity,
      workspaces: props.workspaces,
    });
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/onboarding/checklist',
      { schema: { response: { 200: setupChecklistSchema } } },
      async (request) => {
        const member = await this.members.inActiveWorkspace(request);
        if (member === null) {
          throw new SignInRequiredError();
        }
        return this.checklist.report({ workspaceId: member.workspaceId });
      },
    );
  }
}
