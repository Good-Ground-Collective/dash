import {
  type CheckJobLogs,
  checkJobLogsCapability,
  checkJobReportSchema,
  type IntegrationRegistry,
} from '@dash/integrations-core';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { CheckJobSignInRequiredError } from '#src/github-feed/errors.ts';
import type { CheckJobRepository } from '#src/github-feed/repositories/check-jobs/check-job-repository.ts';
import {
  type CheckJobReader,
  InstalledCheckJobReader,
} from '#src/github-feed/services/check-job-reader/check-job-reader.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import { SignedInMember } from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

const checkJobParamsSchema = z.object({
  jobId: z.coerce
    .number()
    .int()
    .positive()
    .describe('GitHub’s id of the Actions job, as a check run reports it.'),
});

/** `GET /integrations/github/check-jobs/:jobId`: a failing check's steps and the end of the failing step's log, read from GitHub when asked for. */
export class CheckJobRoutes {
  private readonly jobs: CheckJobReader;
  private readonly members: SignedInMember;

  constructor(props: {
    jobs: CheckJobReader;
    identity: Pick<Identity, 'session'>;
    workspaces: Pick<WorkspaceRepository, 'membership'>;
  }) {
    this.jobs = props.jobs;
    this.members = new SignedInMember(props);
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/integrations/github/check-jobs/:jobId',
      {
        schema: {
          params: checkJobParamsSchema,
          response: { 200: checkJobReportSchema },
        },
      },
      async (request) => {
        const member = await this.members.inActiveWorkspace(request);
        if (member === null) {
          throw new CheckJobSignInRequiredError();
        }
        return this.jobs.read({
          workspaceId: member.workspaceId,
          jobId: request.params.jobId,
        });
      },
    );
  }

  /** Reads through the GitHub check job logs the registry offers, or none without the App. */
  static fromRegistry(props: {
    registry: IntegrationRegistry;
    checkJobs: CheckJobRepository;
    identity: Pick<Identity, 'session'>;
    workspaces: Pick<WorkspaceRepository, 'membership'>;
  }): CheckJobRoutes {
    const logs: CheckJobLogs | null =
      props.registry
        .offering(checkJobLogsCapability)
        .find(({ integration }) => integration.provider === 'github')
        ?.implementation ?? null;

    return new CheckJobRoutes({
      jobs: new InstalledCheckJobReader({ jobs: props.checkJobs, logs }),
      identity: props.identity,
      workspaces: props.workspaces,
    });
  }
}
