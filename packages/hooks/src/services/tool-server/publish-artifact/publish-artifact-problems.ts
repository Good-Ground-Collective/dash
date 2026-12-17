import {
  type FieldProblem,
  PublishArtifactCheck,
} from '@good-ground-collective/agentic-communication-standards';
import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { z } from 'zod';

import { ArtifactContentCheck } from '#src/services/artifact-publisher/artifact-content-check.js';
import { ArtifactContentError } from '#src/services/artifact-publisher/artifact-errors.js';
import { FileArtifactFolder } from '#src/services/artifact-publisher/artifact-folder.js';
import { artifactAudienceSchema } from '#src/services/artifact-publisher/artifact-request.js';
import type { ArtifactSourceAllowance } from '#src/services/tool-server/publish-artifact/artifact-source-allowance.js';
import { ArtifactSourceFolders } from '#src/services/tool-server/publish-artifact/artifact-source-folders.js';
import { publishArtifactCallSchema } from '#src/services/tool-server/publish-artifact/publish-artifact-call.js';
import { PublishArtifactPaths } from '#src/services/tool-server/publish-artifact/publish-artifact-paths.js';
import type { SalvagedCall } from '#src/services/tool-server/publish-artifact/publish-artifact-salvage.js';
import type { ToolArguments } from '#src/services/tool-server/tool-input/tool-arguments.js';
import { ToolInputProblems } from '#src/services/tool-server/tool-input/tool-input-problems.js';
import {
  OutsideArtifactFoldersError,
  RelativeArtifactPathError,
} from '#src/services/tool-server/tool-server-errors.js';

const publishArtifactProblemsPropsSchema = z.object({
  mailboxRoot: z.string().startsWith('/'),
  folders: z.instanceof(ArtifactSourceFolders),
});

export type PublishArtifactProblemsProps = z.input<
  typeof publishArtifactProblemsPropsSchema
>;

const inputProblems = new ToolInputProblems({
  schema: publishArtifactCallSchema,
});

/**
 * Every problem with a `publish_artifact` call that can be found without sending anything, so
 * the agent fixes them in one pass: what the input schema finds, the rules across fields, an
 * audience that is neither `owner` nor `record`, each file that is outside the folders the tool
 * may publish from, missing, unreadable for its kind or over the size limit, a relative path
 * with no working directory to resolve it against, and a revision of an artifact this session
 * did not publish. A file outside the allowed folders is refused before any of its content is
 * read, whether or not it exists. A field that can't be read does not hide the checks on the
 * others. Nothing is written.
 */
export class PublishArtifactProblems {
  private readonly mailboxRoot: string;
  private readonly folders: ArtifactSourceFolders;

  constructor(props: PublishArtifactProblemsProps) {
    const valid = publishArtifactProblemsPropsSchema.parse(props);

    this.mailboxRoot = valid.mailboxRoot;
    this.folders = valid.folders;
  }

  async in(props: {
    args: ToolArguments;
    parsed: ReturnType<typeof publishArtifactCallSchema.safeParse>;
    salvaged: SalvagedCall;
    sessionId: string | undefined;
  }): Promise<FieldProblem[]> {
    const { args, parsed, salvaged, sessionId } = props;

    return [
      ...(parsed.success ? [] : inputProblems.in(args)),
      ...PublishArtifactProblems.crossFieldProblems(salvaged),
      ...PublishArtifactProblems.audienceProblems(salvaged),
      ...(await this.fileProblems(salvaged)),
      ...(await this.revisionProblems({ salvaged, sessionId })),
    ];
  }

  private async fileProblems({
    readable,
  }: SalvagedCall): Promise<FieldProblem[]> {
    const { kind, cwd } = readable;
    const files = [
      ...(readable.path === undefined
        ? []
        : [{ at: 'path', file: readable.path }]),
      ...(readable.variants ?? []).map(({ path: file }, index) => ({
        at: `variants.${index}.path`,
        file,
      })),
    ];

    const allowance = this.folders.forWorkingFolder(cwd);
    const found = await Promise.all(
      files.map(({ at, file }) =>
        this.fileProblem({ at, file, kind, cwd, allowance }),
      ),
    );

    return found.flat();
  }

  private async fileProblem(props: {
    at: string;
    file: string;
    kind: SalvagedCall['readable']['kind'];
    cwd: string | undefined;
    allowance: ArtifactSourceAllowance;
  }): Promise<FieldProblem[]> {
    const { at, file, kind, cwd, allowance } = props;

    try {
      const resolved = PublishArtifactPaths.resolve({ path: file, cwd });
      const readFrom = await allowance.pathToRead({ given: file, resolved });

      if (kind !== undefined) {
        await ArtifactContentCheck.load({ file: resolved, readFrom, kind });
      }
      return [];
    } catch (cause) {
      if (
        cause instanceof ArtifactContentError ||
        cause instanceof OutsideArtifactFoldersError ||
        cause instanceof RelativeArtifactPathError
      ) {
        return [{ path: at, message: cause.message }];
      }
      throw cause;
    }
  }

  private async revisionProblems(props: {
    salvaged: SalvagedCall;
    sessionId: string | undefined;
  }): Promise<FieldProblem[]> {
    const { artifactId } = props.salvaged.readable;
    const { sessionId } = props;
    if (artifactId === undefined || sessionId === undefined) {
      return [];
    }

    const mailbox = new SessionMailbox({ root: this.mailboxRoot, sessionId });
    const last = await new FileArtifactFolder({
      directory: mailbox.artifactsDirectory,
    }).lastPublished(artifactId);

    return last === undefined
      ? [PublishArtifactProblems.unknownArtifact(artifactId)]
      : [];
  }

  /** The problem for a revision of an artifact this session did not publish. */
  static unknownArtifact(artifactId: string): FieldProblem {
    return {
      path: 'artifactId',
      message: `This session has not published artifact ${artifactId}, and only the session that published an artifact can revise it. Leave artifactId out to publish a new artifact.`,
    };
  }

  private static crossFieldProblems({
    readable,
    sourceReadable,
  }: SalvagedCall): FieldProblem[] {
    return PublishArtifactCheck.problems({
      path: readable.path,
      variants: readable.variants,
      widths: readable.widths ?? [],
    }).filter(
      ({ path }) => sourceReadable || (path !== 'path' && path !== 'variants'),
    );
  }

  private static audienceProblems({ readable }: SalvagedCall): FieldProblem[] {
    const { audience } = readable;
    if (
      audience === undefined ||
      artifactAudienceSchema.safeParse(audience).success
    ) {
      return [];
    }

    return [
      {
        path: 'audience',
        message: `Use \`owner\` or \`record\`, or leave it out for \`record\`. Got ${JSON.stringify(audience)}.`,
      },
    ];
  }
}
