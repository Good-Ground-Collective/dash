import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import {
  artifactLibraryParamsSchema,
  artifactLibraryQuerySchema,
} from '#src/artifacts/contracts/artifact-library-request.ts';
import {
  artifactLibraryDetailSchema,
  artifactLibraryListSchema,
} from '#src/artifacts/contracts/artifact-library-response.ts';
import { ArtifactLibraryCursor } from '#src/artifacts/definitions/artifact-library-cursors/artifact-library-cursor.ts';
import {
  ArtifactLibrarySignInRequiredError,
  ArtifactNotFoundError,
} from '#src/artifacts/errors.ts';
import { ArtifactLibraryPresenter } from '#src/artifacts/exposures/artifact-library-routes/artifact-library-presenter.ts';
import type { ArtifactComments } from '#src/artifacts/repositories/artifact-comments/artifact-comments.ts';
import type { ArtifactLibrary } from '#src/artifacts/repositories/artifact-library/artifact-library.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import {
  type ActiveMember,
  SignedInMember,
} from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

const artifactLibraryRoutesPropsSchema = z.object({
  library: z.custom<ArtifactLibrary>(),
  comments: z.custom<Pick<ArtifactComments, 'openCounts'>>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
  thumbnailOrigin: z
    .url()
    .nullable()
    .describe(
      'The origin that serves thumbnails. Null while artifact storage is not configured.',
    ),
});

/**
 * What agents have handed the signed-in person's active workspace: `GET /api/artifacts`, a page at a time with the newest accepted version first, and `GET /api/artifacts/:artifactId`. An artifact appears once it has an accepted version, whether or not a question or ticket mentions it. One of another workspace, one that does not exist and one with no accepted version answer 404. A signed-out request answers 401, and a person with no active workspace 409. Nothing here gives out the hash that opens an artifact's file.
 */
export class ArtifactLibraryRoutes {
  private readonly library: ArtifactLibrary;
  private readonly comments: Pick<ArtifactComments, 'openCounts'>;
  private readonly members: SignedInMember;
  private readonly thumbnailOrigin: string | null;

  constructor(props: z.input<typeof artifactLibraryRoutesPropsSchema>) {
    const parsed = artifactLibraryRoutesPropsSchema.parse(props);
    this.library = parsed.library;
    this.comments = parsed.comments;
    this.members = new SignedInMember({
      identity: parsed.identity,
      workspaces: parsed.workspaces,
    });
    this.thumbnailOrigin = parsed.thumbnailOrigin;
  }

  register(app: ZodFastifyInstance): void {
    this.registerList(app);
    this.registerRead(app);
  }

  private registerList(app: ZodFastifyInstance): void {
    app.get(
      '/api/artifacts',
      {
        schema: {
          querystring: artifactLibraryQuerySchema,
          response: { 200: artifactLibraryListSchema },
        },
      },
      async (request) => {
        const { workspaceId } = await this.signedInMember(request);
        const { cursor, ...filter } = request.query;
        const page = await this.library.list({
          workspaceId,
          ...filter,
          before: cursor,
        });
        const counts = await this.comments.openCounts({
          workspaceId,
          artifactIds: page.entries.map(({ history }) => history.artifact.id),
        });

        return {
          artifacts: page.entries.flatMap((entry) => {
            const item = ArtifactLibraryPresenter.item({
              entry,
              openComments: counts.get(entry.history.artifact.id) ?? 0,
              thumbnailOrigin: this.thumbnailOrigin,
            });
            return item === null ? [] : [item];
          }),
          next:
            page.next === null ? null : ArtifactLibraryCursor.encode(page.next),
        };
      },
    );
  }

  private registerRead(app: ZodFastifyInstance): void {
    app.get(
      '/api/artifacts/:artifactId',
      {
        schema: {
          params: artifactLibraryParamsSchema,
          response: { 200: artifactLibraryDetailSchema },
        },
      },
      async (request) => {
        const { workspaceId } = await this.signedInMember(request);
        const { artifactId } = request.params;
        const detail = await this.library.find({
          workspaceId,
          artifactId,
        });
        if (detail === null) {
          throw new ArtifactNotFoundError();
        }

        const counts = await this.comments.openCounts({
          workspaceId,
          artifactIds: [artifactId],
        });
        const shown = ArtifactLibraryPresenter.detail({
          detail,
          openComments: counts.get(artifactId) ?? 0,
          thumbnailOrigin: this.thumbnailOrigin,
        });
        if (shown === null) {
          throw new ArtifactNotFoundError();
        }
        return shown;
      },
    );
  }

  private async signedInMember(request: FastifyRequest): Promise<ActiveMember> {
    const member = await this.members.inActiveWorkspace(request);
    if (member === null) {
      throw new ArtifactLibrarySignInRequiredError();
    }
    return member;
  }
}
