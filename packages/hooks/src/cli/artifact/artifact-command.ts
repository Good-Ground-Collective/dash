import { parseArgs } from 'node:util';

import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { ZodError } from 'zod';

import { ArtifactArguments } from '#src/cli/artifact/artifact-arguments.js';
import { ArtifactPublishing } from '#src/cli/artifact/artifact-publishing.js';
import { ArtifactWait } from '#src/cli/artifact/artifact-wait.js';
import { ArtifactWaitConfig } from '#src/config/artifact-wait-config.js';
import { AwaitConfig } from '#src/config/await-config.js';
import {
  ArtifactContentError,
  ArtifactSessionMissingError,
  ArtifactUsageError,
  InvalidArtifactEnvelopeError,
  UnknownArtifactError,
} from '#src/services/artifact-publisher/artifact-errors.js';
import {
  type ArtifactRequest,
  artifactRequestSchema,
} from '#src/services/artifact-publisher/artifact-request.js';
import { GitRemoteLinks } from '#src/services/artifact-publisher/git-remote-links.js';

const artifactOptions = {
  help: { type: 'boolean', short: 'h' },
  session: { type: 'string' },
  kind: { type: 'string' },
  widths: { type: 'string' },
  title: { type: 'string' },
  variant: { type: 'string', multiple: true },
  artifact: { type: 'string' },
  addresses: { type: 'string' },
  audience: { type: 'string' },
  wait: { type: 'boolean' },
  repository: { type: 'string' },
  branch: { type: 'string' },
  ticket: { type: 'string' },
  'pull-request': { type: 'string' },
  epic: { type: 'string' },
  initiative: { type: 'string' },
} as const;

/** The `dash-hooks artifact` usage, printed by `--help` and listed in `dash-hooks --help`. */
export const artifactUsage = `dash-hooks artifact [<file>] --kind html|image|markdown|document|mermaid --widths compact,wide --title <title>
                     [--variant <key>=<label>=<file> ...]
                     [--artifact <artifactId>] [--addresses <commentId,...>]
                     [--audience owner|record] [--wait]
                     [--repository <owner/name>] [--branch <name>] [--ticket <ref>] [--pull-request <ref>]
                     [--epic <ref>] [--initiative <ref>]
                     [--session <id>]

Hands a file to Dash. Give one <file>, or up to four --variant options to compare alternatives.
Prints { artifactId, version, envelopeId, variants: [{ key, sha256 }] } as JSON; refer to the
artifactId in an agent.question. --artifact publishes the next version of an artifact this
session published. Repository and branch default to the working directory's git remote and branch.
--audience says who the artifact is for: owner when it was made for the owner to look at, record for
evidence such as QA; leave it out for record. The session defaults to CLAUDE_CODE_SESSION_ID.
Published means written to this machine, not accepted by Dash. If something after the write fails, such
as saving the record --artifact reads, the JSON is still printed, stderr says what failed and the exit
code is not changed by it. --wait then starts the relay and waits for Dash's verdict for up to 20
seconds, printing it after the JSON.
Its exit code: 0 accepted, 2 no verdict in time or nothing here will deliver the artifact (it is queued
and not visible), 5 Dash refused the version (the reasons are printed; publish a corrected version with
--artifact), 1 waiting failed. Without --wait the command prints and exits as described above.`;

/**
 * `dash-hooks artifact`: copies a file into the session mailbox's `artifacts/` folder, named by its
 * content hash, and then writes the `agent.artifact` envelope that refers to it. Every file is checked
 * first and a failed check writes nothing. It prints the artifact ID, version, envelope ID and
 * content hashes as JSON and exits 0; 3 means bad arguments or no session, 4 a file failed its
 * check, 1 anything else, which goes to `hooks.log`. A failure after the envelope was written, such
 * as saving the version's record, is logged and noted on stderr but still prints the JSON and exits
 * 0, because the artifact is out. With `--wait` it goes on to wait for Dash's verdict, prints it
 * after that JSON and exits with the code `ArtifactWait` gives.
 */
export class ArtifactCommand {
  static readonly EXIT_FAILED = 1;
  static readonly EXIT_BAD_ARGUMENTS = 3;
  static readonly EXIT_BAD_CONTENT = 4;

  static async main(
    args: readonly string[],
    directory: string = process.cwd(),
  ): Promise<void> {
    try {
      const parsed = ArtifactCommand.parse(args);

      if (parsed === 'help') {
        process.stdout.write(`${artifactUsage}\n`);
        return;
      }

      const config = AwaitConfig.fromEnvironment();
      const sessionId = parsed.sessionId ?? config.sessionId;

      if (sessionId === undefined) {
        throw new ArtifactSessionMissingError();
      }

      const waitConfig = parsed.wait
        ? ArtifactWaitConfig.fromEnvironment()
        : undefined;

      const request = await ArtifactCommand.withGitLinks(
        parsed.request,
        directory,
      );
      const mailbox = new SessionMailbox({
        root: config.mailboxRoot,
        sessionId,
      });
      const published = await ArtifactPublishing.run({
        mailbox,
        sessionId,
        request,
      });

      if (waitConfig !== undefined) {
        process.exitCode = await ArtifactWait.run({
          config: waitConfig,
          mailbox,
          sessionId,
          published,
          hadAddresses: request.addresses !== undefined,
        });
      }
    } catch (cause) {
      ArtifactCommand.fail(cause);
    }
  }

  private static async withGitLinks(
    request: ArtifactRequest,
    directory: string,
  ): Promise<ArtifactRequest> {
    if (
      request.links.repository !== undefined &&
      request.links.branch !== undefined
    ) {
      return request;
    }

    const fromGit = await GitRemoteLinks.read(directory);

    return {
      ...request,
      links: {
        ...request.links,
        repository: request.links.repository ?? fromGit.repository,
        branch: request.links.branch ?? fromGit.branch,
      },
    };
  }

  private static parse(args: readonly string[]):
    | 'help'
    | {
        request: ArtifactRequest;
        sessionId: string | undefined;
        wait: boolean;
      } {
    try {
      const { values, positionals } = parseArgs({
        args: args.slice(1),
        allowPositionals: true,
        options: artifactOptions,
      });

      if (values.help === true) {
        return 'help';
      }

      return {
        sessionId: values.session,
        wait: values.wait === true,
        request: artifactRequestSchema.parse({
          kind: values.kind,
          widths: values.widths,
          title: values.title,
          variants: ArtifactArguments.variants({
            variants: values.variant,
            positionals,
            title: values.title,
          }),
          artifactId: values.artifact,
          addresses: values.addresses,
          audience: values.audience,
          links: ArtifactArguments.links(values),
        }),
      };
    } catch (cause) {
      if (cause instanceof ArtifactUsageError) {
        throw cause;
      }
      throw new ArtifactUsageError({
        detail:
          cause instanceof ZodError
            ? ArtifactArguments.describeIssues(cause)
            : 'Unrecognised arguments',
      });
    }
  }

  private static fail(cause: unknown): void {
    if (
      cause instanceof ArtifactUsageError ||
      cause instanceof ArtifactSessionMissingError
    ) {
      process.stderr.write(`dash-hooks artifact: ${cause.message}\n`);
      process.exitCode = ArtifactCommand.EXIT_BAD_ARGUMENTS;
      return;
    }
    if (cause instanceof UnknownArtifactError) {
      process.stderr.write(
        `dash-hooks artifact: ${cause.message}; leave out --artifact to publish a new one\n`,
      );
      process.exitCode = ArtifactCommand.EXIT_BAD_ARGUMENTS;
      return;
    }
    if (
      cause instanceof ArtifactContentError ||
      cause instanceof InvalidArtifactEnvelopeError
    ) {
      process.stderr.write(`dash-hooks artifact: ${cause.message}\n`);
      process.exitCode = ArtifactCommand.EXIT_BAD_CONTENT;
      return;
    }

    process.exitCode = ArtifactCommand.EXIT_FAILED;
    process.stderr.write(
      ArtifactPublishing.logFailure(cause)
        ? 'dash-hooks artifact failed; details are in hooks.log\n'
        : 'dash-hooks artifact failed\n',
    );
  }
}
