import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  type AgentArtifact,
  type AgentQuestion,
  agentArtifact,
  agentQuestion,
} from '@good-ground-collective/agentic-communication-standards';
import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { z } from 'zod';

import { McpStdioClient } from '#src/__tests__/support/mcp-client/mcp-stdio-client.js';
import { RealWait } from '#src/__tests__/support/real-wait/real-wait.js';
import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { ToolServerConfig } from '#src/config/tool-server-config.js';
import { FileHookLog } from '#src/services/hook-log/hook-log.js';
import {
  AddServiceTool,
  type AddServiceToolProps,
} from '#src/services/tool-server/add-service/add-service-tool.js';
import { AskHumanTool } from '#src/services/tool-server/ask-human-tool.js';
import { GetAnswerTool } from '#src/services/tool-server/get-answer-tool.js';
import { RecallTool } from '#src/services/tool-server/recall/recall-tool.js';
import {
  RememberTool,
  type RememberToolProps,
} from '#src/services/tool-server/remember/remember-tool.js';
import {
  ReportIssueTool,
  type ReportIssueToolProps,
} from '#src/services/tool-server/report-issue/report-issue-tool.js';
import {
  PublishArtifactTool,
  type PublishArtifactToolProps,
} from '#src/services/tool-server/publish-artifact/publish-artifact-tool.js';

/** A throwaway state directory and a tool server configuration that can reach nothing outside it: the relay's configuration is looked for in the scratch folder only. */
export class ToolServerScratch {
  readonly state: ScratchState;
  readonly log: FileHookLog;

  private readonly servers: McpStdioClient[] = [];

  constructor(props: { taskId?: string; sandbox?: string } = {}) {
    this.state = new ScratchState(props);
    this.log = new FileHookLog({ logPath: this.state.config.logPath });
  }

  config(
    props: {
      startupSessionId?: string | undefined;
      environment?: Record<string, string>;
      homeFolder?: string;
      temporaryFolders?: string[];
    } = {},
  ): ToolServerConfig {
    return new ToolServerConfig({
      hooks: this.state.config,
      startupSessionId: props.startupSessionId,
      homeFolder: props.homeFolder ?? ToolServerScratch.HOME_FOLDER,
      temporaryFolders: props.temporaryFolders ?? [tmpdir()],
      environment: {
        XDG_CONFIG_HOME: this.state.directory,
        ...props.environment,
      },
    });
  }

  addServiceTool(
    props: Parameters<ToolServerScratch['config']>[0] &
      Pick<AddServiceToolProps, 'waitLimitMs'> = {},
  ): AddServiceTool {
    const { waitLimitMs, ...settings } = props;
    const toolProps: AddServiceToolProps = {
      config: this.config(settings),
      log: this.log,
    };

    if (waitLimitMs !== undefined) {
      toolProps.waitLimitMs = waitLimitMs;
    }
    return new AddServiceTool(toolProps);
  }

  askTool(
    props: Parameters<ToolServerScratch['config']>[0] = {},
  ): AskHumanTool {
    return new AskHumanTool({ config: this.config(props), log: this.log });
  }

  answerTool(startupSessionId?: string): GetAnswerTool {
    return new GetAnswerTool({
      config: this.config({ startupSessionId }),
      log: this.log,
    });
  }

  publishTool(
    props: Parameters<ToolServerScratch['config']>[0] &
      Pick<PublishArtifactToolProps, 'waitLimitMs'> = {},
  ): PublishArtifactTool {
    const { waitLimitMs, ...settings } = props;
    const toolProps: PublishArtifactToolProps = {
      config: this.config(settings),
      log: this.log,
    };

    if (waitLimitMs !== undefined) {
      toolProps.waitLimitMs = waitLimitMs;
    }
    return new PublishArtifactTool(toolProps);
  }

  recallTool(
    props: Parameters<ToolServerScratch['config']>[0] = {},
  ): RecallTool {
    return new RecallTool({ config: this.config(props), log: this.log });
  }

  rememberTool(
    props: Parameters<ToolServerScratch['config']>[0] &
      Pick<RememberToolProps, 'waitLimitMs'> = {},
  ): RememberTool {
    const { waitLimitMs, ...settings } = props;
    const toolProps: RememberToolProps = {
      config: this.config(settings),
      log: this.log,
    };

    if (waitLimitMs !== undefined) {
      toolProps.waitLimitMs = waitLimitMs;
    }
    return new RememberTool(toolProps);
  }

  reportIssueTool(
    props: Parameters<ToolServerScratch['config']>[0] &
      Pick<ReportIssueToolProps, 'waitLimitMs'> = {},
  ): ReportIssueTool {
    const { waitLimitMs, ...settings } = props;
    const toolProps: ReportIssueToolProps = {
      config: this.config(settings),
      log: this.log,
    };

    if (waitLimitMs !== undefined) {
      toolProps.waitLimitMs = waitLimitMs;
    }
    return new ReportIssueTool(toolProps);
  }

  /**
   * A real `dash-hooks mcp` process in the scratch environment. Its own home folder and
   * temporary folder are set in its environment only. `remove` ends it if the test did not.
   */
  startServer(environment: Record<string, string> = {}): McpStdioClient {
    const server = McpStdioClient.start({
      stateDirectory: this.state.directory,
      mailboxRoot: this.state.config.mailboxRoot,
      env: {
        HOME: ToolServerScratch.HOME_FOLDER,
        TMPDIR: tmpdir(),
        ...environment,
      },
    });

    this.servers.push(server);
    return server;
  }

  /** A folder with the `.git` files a repository on a branch has, as `WorkspaceProbe` reads them. */
  async repository(props: {
    name: string;
    branch: string;
    remote: string;
  }): Promise<string> {
    const directory = path.join(this.state.directory, props.name);
    await mkdir(path.join(directory, '.git'), { recursive: true });
    await writeFile(
      path.join(directory, '.git', 'HEAD'),
      `ref: refs/heads/${props.branch}\n`,
    );
    await writeFile(
      path.join(directory, '.git', 'config'),
      `[remote "origin"]\n\turl = ${props.remote}\n`,
    );

    return directory;
  }

  /**
   * Every name in the session's outbox, finished or not, so a test that expects nothing was
   * written is not fooled by a file it hides.
   */
  async outboxNames(sessionId: string): Promise<string[]> {
    return readdir(this.mailbox(sessionId).outboxDirectory).catch(() => []);
  }

  /** The records in the session's outbox. A dot-prefixed file is a record still being written, so it is not listed. */
  async outboxFiles(sessionId: string): Promise<string[]> {
    const names = await this.outboxNames(sessionId);

    return names.filter(
      (name) => name.endsWith('.json') && !name.startsWith('.'),
    );
  }

  /** The envelopes in the session's outbox, as written. */
  async outboxEnvelopes(sessionId: string): Promise<unknown[]> {
    const mailbox = this.mailbox(sessionId);

    return Promise.all(
      (await this.outboxFiles(sessionId)).map(async (file) =>
        JSON.parse(
          await readFile(path.join(mailbox.outboxDirectory, file), 'utf8'),
        ),
      ),
    );
  }

  /** A page with the viewport tag Dash checks for, written into the scratch folder, and its path. */
  async page(name: string): Promise<string> {
    const file = path.join(this.state.directory, name);

    await writeFile(
      file,
      `<meta name="viewport" content="width=device-width"><p>${name}`,
    );
    return file;
  }

  async artifacts(sessionId: string): Promise<AgentArtifact[]> {
    const mailbox = this.mailbox(sessionId);

    return Promise.all(
      (await this.outboxFiles(sessionId)).map(async (file) =>
        agentArtifact.schema.parse(
          JSON.parse(
            await readFile(path.join(mailbox.outboxDirectory, file), 'utf8'),
          ),
        ),
      ),
    );
  }

  /** The `agent.artifact` a tool writes to the session's outbox, once it is there. */
  async untilArtifact(sessionId: string): Promise<AgentArtifact> {
    return RealWait.untilFound(async () => {
      const [first] = await this.artifacts(sessionId);
      return first;
    }, `an agent.artifact in the outbox of ${sessionId}`);
  }

  async questions(sessionId: string): Promise<AgentQuestion[]> {
    const mailbox = this.mailbox(sessionId);

    return Promise.all(
      (await this.outboxFiles(sessionId)).map(async (file) =>
        agentQuestion.schema.parse(
          JSON.parse(
            await readFile(path.join(mailbox.outboxDirectory, file), 'utf8'),
          ),
        ),
      ),
    );
  }

  mailbox(sessionId: string): SessionMailbox {
    return new SessionMailbox({
      root: this.state.config.mailboxRoot,
      sessionId,
    });
  }

  async remove(): Promise<void> {
    for (const server of this.servers) {
      server.kill();
    }
    await this.stopRelay();
    await this.state.remove();
  }

  /** Ends the relay a test started, found by the pid file in the scratch folder. A relay with an open question would otherwise keep running after the test. */
  private async stopRelay(): Promise<void> {
    const pid = z.coerce
      .number()
      .int()
      .positive()
      .safeParse(
        await readFile(this.state.config.relayPidPath, 'utf8').catch(() => ''),
      );

    if (pid.success) {
      try {
        process.kill(pid.data);
      } catch {
        return;
      }
    }
  }

  /**
   * A home folder that is nobody's and outside every temporary folder, so no test reads the
   * real one and the scratch folders still count as temporary.
   */
  static readonly HOME_FOLDER = '/nonexistent/dash-home';

  static readonly QUESTIONS = [
    {
      question: 'Which layout?',
      header: 'Layout',
      options: [{ label: 'Tabs' }, { label: 'Sidebar' }],
    },
  ];

  /** The reply a tool gives a call it refuses, listing `problems` one to a line. */
  static refusal(props: { tool: string; problems: string[] }) {
    return {
      content: [
        {
          type: 'text',
          text: [
            `${props.tool} was not run, so nothing was changed. Fix every problem below, then call it again.`,
            ...props.problems.map((problem) => `- ${problem}`),
          ].join('\n'),
        },
      ],
      isError: true,
    };
  }
}
