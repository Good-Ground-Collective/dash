import { parseArgs } from 'node:util';

import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { ZodError } from 'zod';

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
  variantArgumentSchema,
} from '#src/services/artifact-publisher/artifact-request.js';
import { GitRemoteLinks } from '#src/services/artifact-publisher/git-remote-links.js';
import { FileHookLog } from '#src/services/hook-log/hook-log.js';

/** The `dash-hooks artifact` usage, printed by `--help` and listed in `dash-hooks --help`. */
export const artifactUsage = `dash-hooks artifact [<file>] --kind html|image|markdown|document|mermaid --widths compact,wide --title <title>
                     [--variant <key>=<label>=<file> ...]
                     [--artifact <artifactId>] [--addresses <commentId,...>]
                     [--repository <owner/name>] [--branch <name>] [--ticket <ref>] [--pull-request <ref>]
                     [--epic <ref>] [--initiative <ref>]
                     [--session <id>]

Hands a file to Dash. Give one <file>, or up to four --variant options to compare alternatives.
Prints { artifactId, version, envelopeId, variants: [{ key, sha256 }] } as JSON; refer to the
artifactId in an agent.question. --artifact publishes the next version of an artifact this
session published. Repository and branch default to the working directory's git remote and branch.
The session defaults to CLAUDE_CODE_SESSION_ID.`;

/**
 * `dash-hooks artifact`: copies a file into the session mailbox's `artifacts/` folder, named by its
 * content hash, and then writes the `agent.artifact` envelope that refers to it. Every file is checked
 * first and a failed check writes nothing. It prints the artifact ID, version, envelope ID and
 * content hashes as JSON and exits 0; 3 means bad arguments or no session, 4 a file failed its
 * check, 1 anything else, which goes to `hooks.log`.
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

      const request = await ArtifactCommand.withGitLinks(
        parsed.request,
        directory,
      );
      const published = await new MailboxArtifactPublisher().publish({
        mailbox: new SessionMailbox({ root: config.mailboxRoot, sessionId }),
        sessionId,
        request,
        now: new Date(),
      });

      process.stdout.write(`${JSON.stringify(published)}\n`);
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

  private static parse(
    args: readonly string[],
  ): 'help' | { request: ArtifactRequest; sessionId: string | undefined } {
    try {
      const { values, positionals } = parseArgs({
        args: args.slice(1),
        allowPositionals: true,
        options: {
          help: { type: 'boolean', short: 'h' },
          session: { type: 'string' },
          kind: { type: 'string' },
          widths: { type: 'string' },
          title: { type: 'string' },
          variant: { type: 'string', multiple: true },
          artifact: { type: 'string' },
          addresses: { type: 'string' },
          repository: { type: 'string' },
          branch: { type: 'string' },
          ticket: { type: 'string' },
          'pull-request': { type: 'string' },
          epic: { type: 'string' },
          initiative: { type: 'string' },
        },
      });

      if (values.help === true) {
        return 'help';
      }

      return {
        sessionId: values.session,
        request: artifactRequestSchema.parse({
          kind: values.kind,
          widths: values.widths,
          title: values.title,
          variants: ArtifactCommand.variants({
            variants: values.variant,
            positionals,
            title: values.title,
          }),
          artifactId: values.artifact,
          addresses: values.addresses,
          links: ArtifactCommand.links(values),
        }),
      };
    } catch (cause) {
      if (cause instanceof ArtifactUsageError) {
        throw cause;
      }
      throw new ArtifactUsageError({
        detail:
          cause instanceof ZodError
            ? ArtifactCommand.describeIssues(cause)
            : 'Unrecognised arguments',
      });
    }
  }

  private static links(values: {
    repository?: string;
    branch?: string;
    ticket?: string;
    epic?: string;
    initiative?: string;
    'pull-request'?: string;
  }) {
    return {
      repository: values.repository,
      branch: values.branch,
      ticket: values.ticket,
      epic: values.epic,
      initiative: values.initiative,
      pullRequest: values['pull-request'],
    };
  }

  private static variants(props: {
    variants: string[] | undefined;
    positionals: string[];
    title: string | undefined;
  }): { key: string; label: string; file: string }[] {
    const { variants, positionals, title } = props;

    if (positionals.length > 0 && variants !== undefined) {
      throw new ArtifactUsageError({
        detail: 'Give either one file or --variant options, not both',
      });
    }
    if (positionals.length > 1) {
      throw new ArtifactUsageError({
        detail: 'Give one file; use --variant for several',
      });
    }
    if (variants === undefined) {
      return positionals.map((file) => ({
        key: 'A',
        label: title ?? '',
        file,
      }));
    }

    return variants.map((entry) => variantArgumentSchema.parse(entry));
  }

  private static describeIssues(error: ZodError): string {
    return error.issues
      .map(({ path, message }) =>
        path.length === 0
          ? message
          : `${path.map(String).join('.')}: ${message}`,
      )
      .join('; ');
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
