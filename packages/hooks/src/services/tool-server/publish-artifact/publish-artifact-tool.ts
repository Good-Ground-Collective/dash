import {
  publishArtifact,
  type PublishArtifactOutput,
} from '@good-ground-collective/agentic-communication-standards';
import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { z } from 'zod';

import { ToolServerConfig } from '#src/config/tool-server-config.js';
import { DeliveryRelay } from '#src/services/delivery-relay/delivery-relay.js';
import type { HookLog } from '#src/services/hook-log/hook-log.js';
import { InboxFile } from '#src/services/inbox-file/inbox-file.js';
import { FileMissionScopeStore } from '#src/services/mission-scope/mission-scope-store.js';
import { AgentLinkFiller } from '#src/services/tool-server/agent-link-filler.js';
import { ArtifactSourceFolders } from '#src/services/tool-server/publish-artifact/artifact-source-folders.js';
import {
  type PublishArtifactCall,
  publishArtifactCallSchema,
} from '#src/services/tool-server/publish-artifact/publish-artifact-call.js';
import { PublishArtifactProblems } from '#src/services/tool-server/publish-artifact/publish-artifact-problems.js';
import {
  type PublishArtifactReplyContext,
  PublishArtifactReply,
} from '#src/services/tool-server/publish-artifact/publish-artifact-reply.js';
import { PublishArtifactSalvage } from '#src/services/tool-server/publish-artifact/publish-artifact-salvage.js';
import { PublishArtifactWriter } from '#src/services/tool-server/publish-artifact/publish-artifact-writer.js';
import { ToolCallGuard } from '#src/services/tool-server/tool-call-guard.js';
import type { ToolArguments } from '#src/services/tool-server/tool-input/tool-arguments.js';
import {
  type ToolReply,
  ToolReplies,
} from '#src/services/tool-server/tool-replies.js';
import { UnknownSessionError } from '#src/services/tool-server/tool-server-errors.js';
import { VerdictFileRemoval } from '#src/services/verdict-waiter/verdict-file-removal.js';
import { MailboxVerdictWaiter } from '#src/services/verdict-waiter/verdict-waiter.js';

export const publishArtifactToolPropsSchema = z.object({
  config: z.instanceof(ToolServerConfig),
  log: z.custom<HookLog>(),
  waitLimitMs: z
    .int()
    .nonnegative()
    .default(MailboxVerdictWaiter.LIMIT_MS)
    .describe(
      "How long a call waits for Dash's verdict before it reports the version as queued.",
    ),
});

export type PublishArtifactToolProps = z.input<
  typeof publishArtifactToolPropsSchema
>;

/**
 * `publish_artifact`: checks the call, publishes the files the way `dash-hooks artifact` does,
 * starts the relay and waits up to the limit for Dash's verdict on that session, artifact and
 * version. Every problem found locally is reported together and nothing is written. Once the
 * artifact is written, nothing that goes wrong afterwards, such as starting the relay or reading a
 * verdict, fails the call: the agent would publish again and the owner would get two. The reply
 * then reports the version as queued, with its artifactId and version. A verdict file is deleted
 * only once the reply that carries its verdict has been built, and a refusal record is left
 * because the forwarder owns it. Waiting ends when the client cancels the call or the connection
 * closes.
 */
export class PublishArtifactTool {
  private readonly config: ToolServerConfig;
  private readonly log: HookLog;
  private readonly waitLimitMs: number;
  private readonly guard: ToolCallGuard;
  private readonly relay: DeliveryRelay;
  private readonly writer: PublishArtifactWriter;
  private readonly problems: PublishArtifactProblems;
  private readonly waiter = new MailboxVerdictWaiter();
  private readonly removal: VerdictFileRemoval;

  constructor(props: PublishArtifactToolProps) {
    const valid = publishArtifactToolPropsSchema.parse(props);

    this.config = valid.config;
    this.log = valid.log;
    this.waitLimitMs = valid.waitLimitMs;
    this.guard = new ToolCallGuard({ log: valid.log });
    this.relay = new DeliveryRelay({
      config: valid.config.hooks,
      environment: valid.config.environment,
      log: valid.log,
      event: 'mcp-relay',
    });
    const folders = new ArtifactSourceFolders({
      homeFolder: valid.config.homeFolder,
      temporaryFolders: valid.config.temporaryFolders,
    });

    this.writer = new PublishArtifactWriter({
      folders,
      links: new AgentLinkFiller({
        missions: new FileMissionScopeStore({ config: valid.config.hooks }),
        log: valid.log,
      }),
      log: valid.log,
    });
    this.removal = new VerdictFileRemoval({
      log: valid.log,
      event: publishArtifact.name,
    });
    this.problems = new PublishArtifactProblems({
      mailboxRoot: valid.config.hooks.mailboxRoot,
      folders,
    });
  }

  async call(
    args: ToolArguments,
    signal: AbortSignal | undefined,
  ): Promise<ToolReply<PublishArtifactOutput>> {
    return this.guard.run({
      tool: publishArtifact.name,
      work: async () => {
        const parsed = publishArtifactCallSchema.safeParse(args);
        const salvaged = PublishArtifactSalvage.from(args);
        const sessionId = this.config.sessionFor(salvaged.readable.sessionId);
        const problems = await this.problems.in({
          args,
          parsed,
          salvaged,
          sessionId,
        });

        if (!parsed.success || problems.length > 0) {
          return ToolReplies.refusal({ tool: publishArtifact.name, problems });
        }
        if (sessionId === undefined) {
          throw new UnknownSessionError();
        }

        return this.publish({ call: parsed.data, sessionId, signal });
      },
    });
  }

  private async publish(props: {
    call: PublishArtifactCall;
    sessionId: string;
    signal: AbortSignal | undefined;
  }): Promise<ToolReply<PublishArtifactOutput>> {
    const { call, sessionId, signal } = props;
    const mailbox = new SessionMailbox({
      root: this.config.hooks.mailboxRoot,
      sessionId,
    });
    const written = await this.writer.write({ call, mailbox, sessionId });

    if ('refusal' in written) {
      return written.refusal;
    }

    const context: PublishArtifactReplyContext = {
      published: written.published,
      audience: call.audience,
      hadAddresses: (call.addresses ?? []).length > 0,
      recordSaved: written.recordSaved,
    };

    try {
      return await this.followUp({ context, mailbox, sessionId, signal });
    } catch (cause) {
      this.log.failure({
        event: publishArtifact.name,
        cause,
        now: new Date(),
      });

      return PublishArtifactReply.queued(context, {
        kind: 'interrupted',
        verdictFiles: PublishArtifactReply.locations({
          mailbox,
          published: written.published,
        }),
      });
    }
  }

  private async followUp(props: {
    context: PublishArtifactReplyContext;
    mailbox: SessionMailbox;
    sessionId: string;
    signal: AbortSignal | undefined;
  }): Promise<ToolReply<PublishArtifactOutput>> {
    const { context, mailbox, sessionId, signal } = props;
    const { published } = context;
    const verdictFiles = PublishArtifactReply.locations({
      mailbox,
      published,
    });
    const undelivered = await this.relay.start();

    if (undelivered !== undefined) {
      return PublishArtifactReply.queued(context, {
        kind: 'undelivered',
        undelivered,
      });
    }

    const outcome = await this.waiter.wait({
      mailbox,
      sessionId,
      artifactId: published.artifactId,
      version: published.version,
      timeoutMs: this.waitLimitMs,
      signal,
    });

    if (outcome.status === 'cancelled') {
      return PublishArtifactReply.queued(context, {
        kind: 'interrupted',
        verdictFiles,
      });
    }
    if (outcome.status === 'timed-out') {
      return PublishArtifactReply.queued(context, {
        kind: 'no-verdict',
        limitMs: this.waitLimitMs,
        leftOutbox: !(await InboxFile.exists(
          mailbox.outboxFile(published.envelopeId),
        )),
        unusableFiles: outcome.unusableFiles,
        verdictFiles,
      });
    }

    const reply = PublishArtifactReply.decided(context, outcome);
    await this.removal.afterReading(outcome);

    return reply;
  }
}
