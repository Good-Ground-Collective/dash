import { parseArgs } from 'node:util';

import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { type z, ZodError } from 'zod';

import { ArtifactArguments } from '#src/cli/artifact-arguments.js';
import {
  ArtifactWait,
  artifactWaitArgumentsSchema,
} from '#src/cli/artifact-wait.js';
import { ArtifactWaitConfig } from '#src/config/artifact-wait-config.js';
import { AwaitConfig } from '#src/config/await-config.js';
import { HooksConfig } from '#src/config/hooks-config.js';
import {
  ArtifactContentError,
  ArtifactSessionMissingError,
  ArtifactUsageError,
  InvalidArtifactEnvelopeError,
  UnknownArtifactError,
} from '#src/services/artifact-publisher/artifact-errors.js';
import { MailboxArtifactPublisher } from '#src/services/artifact-publisher/artifact-publisher.js';
import {
  type ArtifactRequest,
  artifactRequestSchema,
} from '#src/services/artifact-publisher/artifact-request.js';
import { GitRemoteLinks } from '#src/services/artifact-publisher/git-remote-links.js';
import { FileHookLog } from '#src/services/hook-log/hook-log.js';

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
  timeout: { type: 'string' },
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
                     [--audience owner|record] [--wait [--timeout <seconds>]]
                     [--repository <owner/name>] [--branch <name>] [--ticket <ref>] [--pull-request <ref>]
                     [--epic <ref>] [--initiative <ref>]
                     [--session <id>]

Hands a file to Dash. Give one <file>, or up to four --variant options to compare alternatives.
Prints { artifactId, version, envelopeId, variants: [{ key, sha256 }] } as JSON; refer to the
artifactId in an agent.question. --artifact publishes the next version of an artifact this
session published. Repository and branch default to the working directory's git remote and branch.
--audience says who the artifact is for: owner when it was made for the owner to look at, record for
evidence such as QA; leave it out for record. The session defaults to CLAUDE_CODE_SESSION_ID.
Published means written to this machine, not accepted by Dash. --wait then starts the relay and waits
for Dash's verdict, 20 seconds by default and at most 300 with --timeout, printing it after the JSON.
Its exit code: 0 accepted, 2 no verdict in time or nothing here will deliver the artifact (it is queued
and not visible), 5 Dash refused the version (the reasons are printed; publish a corrected version with
--artifact), 1 waiting failed. Without --wait the command prints and exits as described above.`;

/**
 * `dash-hooks artifact`: copies a file into the session mailbox's `artifacts/` folder, named by its
 * content hash, and then writes the `agent.artifact` envelope that refers to it. Every file is checked
 * first and a failed check writes nothing. It prints the artifact ID, version, envelope ID and
 * content hashes as JSON and exits 0; 3 means bad arguments or no session, 4 a file failed its
 * check, 1 anything else, which goes to `hooks.log`. With `--wait` it goes on to wait for Dash's
 * verdict, prints it after that JSON and exits with the code `ArtifactWait` gives.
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

      const waitConfig =
        parsed.wait === undefined
          ? undefined
          : ArtifactWaitConfig.fromEnvironment();

      const request = await ArtifactCommand.withGitLinks(
        parsed.request,
        directory,
      );
      const mailbox = new SessionMailbox({
        root: config.mailboxRoot,
        sessionId,
      });
      const published = await new MailboxArtifactPublisher().publish({
        mailbox,
        sessionId,
        request,
        now: new Date(),
      });

      process.stdout.write(`${JSON.stringify(published)}\n`);

      if (waitConfig !== undefined && parsed.wait !== undefined) {
        process.exitCode = await ArtifactWait.run({
          config: waitConfig,
          mailbox,
          sessionId,
          published,
          timeoutSeconds: parsed.wait.timeoutSeconds,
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
        wait: z.output<typeof artifactWaitArgumentsSchema>;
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
        wait: artifactWaitArgumentsSchema.parse({
          wait: values.wait,
          timeout: values.timeout,
        }),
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
      cause instanceof ArtifactSessionMissingError ||
      cause instanceof UnknownArtifactError
    ) {
      process.stderr.write(`dash-hooks artifact: ${cause.message}\n`);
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
    try {
      new FileHookLog({
        logPath: HooksConfig.fromEnvironment().logPath,
      }).failure({ event: 'artifact', cause, now: new Date() });
    } catch {
      process.stderr.write('dash-hooks artifact failed\n');
      return;
    }
    process.stderr.write(
      'dash-hooks artifact failed; details are in hooks.log\n',
    );
  }
}
