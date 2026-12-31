import { McpServer } from '@modelcontextprotocol/server';
import {
  addService,
  askHuman,
  getAnswer,
  publishArtifact,
  recall,
  remember,
  reportIssue,
} from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { ToolServerConfig } from '#src/config/tool-server-config.js';
import type { HookLog } from '#src/services/hook-log/hook-log.js';
import { addServiceCallSchema } from '#src/services/tool-server/add-service/add-service-call.js';
import { AddServiceTool } from '#src/services/tool-server/add-service/add-service-tool.js';
import {
  AskHumanTool,
  askHumanCallSchema,
} from '#src/services/tool-server/ask-human-tool.js';
import {
  GetAnswerTool,
  getAnswerCallSchema,
} from '#src/services/tool-server/get-answer-tool.js';
import { publishArtifactCallSchema } from '#src/services/tool-server/publish-artifact/publish-artifact-call.js';
import { PublishArtifactTool } from '#src/services/tool-server/publish-artifact/publish-artifact-tool.js';
import { recallCallSchema } from '#src/services/tool-server/recall/recall-call.js';
import { RecallTool } from '#src/services/tool-server/recall/recall-tool.js';
import { rememberCallSchema } from '#src/services/tool-server/remember/remember-call.js';
import { RememberTool } from '#src/services/tool-server/remember/remember-tool.js';
import { reportIssueCallSchema } from '#src/services/tool-server/report-issue/report-issue-call.js';
import { ReportIssueTool } from '#src/services/tool-server/report-issue/report-issue-tool.js';
import { AdvertisedToolInput } from '#src/services/tool-server/tool-input/advertised-tool-input.js';
import { toolServerInstructions } from '#src/services/tool-server/tool-server-instructions.js';

const dashToolServerPropsSchema = z.object({
  config: z.instanceof(ToolServerConfig),
  log: z.custom<HookLog>(),
});

export type DashToolServerProps = z.input<typeof dashToolServerPropsSchema>;

/** Every tool is marked read-only so plan mode does not prompt for them, and always loaded so they are there on the first turn. */
const toolMetadata = {
  annotations: { readOnlyHint: true },
  _meta: { 'anthropic/alwaysLoad': true },
};

/** Builds the MCP server that offers `ask_human`, `get_answer`, `publish_artifact`, `remember`, `recall`, `add_service` and `report_issue`, with the definitions from the standards package. */
export class DashToolServer {
  private readonly log: HookLog;
  private readonly askHumanTool: AskHumanTool;
  private readonly getAnswerTool: GetAnswerTool;
  private readonly publishArtifactTool: PublishArtifactTool;
  private readonly rememberTool: RememberTool;
  private readonly recallTool: RecallTool;
  private readonly addServiceTool: AddServiceTool;
  private readonly reportIssueTool: ReportIssueTool;

  constructor(props: DashToolServerProps) {
    const valid = dashToolServerPropsSchema.parse(props);

    this.log = valid.log;
    this.askHumanTool = new AskHumanTool(valid);
    this.getAnswerTool = new GetAnswerTool(valid);
    this.publishArtifactTool = new PublishArtifactTool(valid);
    this.rememberTool = new RememberTool(valid);
    this.recallTool = new RecallTool(valid);
    this.addServiceTool = new AddServiceTool(valid);
    this.reportIssueTool = new ReportIssueTool(valid);
  }

  /** A new server each time, since an MCP connection owns the server it is served by. */
  create(): McpServer {
    const server = new McpServer(
      { name: 'dash', version: '1.0.0' },
      {
        instructions: toolServerInstructions,
        logger: {
          debug: () => undefined,
          warn: (...args: unknown[]) => {
            this.log.notice({
              event: 'mcp',
              message: args.map(String).join(' '),
              now: new Date(),
            });
          },
        },
      },
    );

    this.registerQuestionTools(server);
    this.registerNoteAndArtifactTools(server);
    this.registerServiceTool(server);
    this.registerReportTool(server);

    return server;
  }

  private registerQuestionTools(server: McpServer): void {
    server.registerTool(
      askHuman.name,
      {
        title: 'Ask the owner in Dash',
        description:
          'Asks the person you work for a question in Dash and returns its questionId at once, without waiting for the reply. The result says how to wait for the answer in the background.',
        inputSchema: new AdvertisedToolInput({ schema: askHumanCallSchema }),
        outputSchema: askHuman.output,
        ...toolMetadata,
      },
      (args) => this.askHumanTool.call(args),
    );
    server.registerTool(
      getAnswer.name,
      {
        title: 'Read an answer from Dash',
        description:
          'Reads the reply to a question asked with ask_human. Returns status open while nobody has settled it, or closed with the answer and its outcome. Reading leaves the answer in place, so asking again gives the same result.',
        inputSchema: new AdvertisedToolInput({ schema: getAnswerCallSchema }),
        outputSchema: getAnswer.output,
        ...toolMetadata,
      },
      (args) => this.getAnswerTool.call(args),
    );
  }

  private registerNoteAndArtifactTools(server: McpServer): void {
    server.registerTool(
      publishArtifact.name,
      {
        title: 'Publish an artifact to Dash',
        description:
          'Puts a file in Dash, such as a page, an image, a note or a diagram, and waits up to 20 seconds for Dash to accept or refuse it. Returns accepted with the artifactId, version and a link to its page, rejected with the reasons, or queued when Dash has not decided yet; queued means it is not visible and may still be refused, so never say it is available. It publishes only files in the working folder, in the rest of its git checkout (a linked worktree is its own checkout) or in a temporary folder, judged by where the file really is, so a link or .. that leads out is refused; a working folder or temporary folder that is the home folder or contains it does not count. A secrets file inside the project can still be published, so never publish one. Problems with the call, including a file outside those folders, are all listed at once and nothing is sent. audience says who it is for: owner when you made it for the owner to look at, record for evidence such as QA, which is the default. To fix a refused version or revise one from this session, call again with its artifactId and every variant you want to keep. When a version is refused, its addresses comments may or may not be marked as answered, so name them again in the corrected version.',
        inputSchema: new AdvertisedToolInput({
          schema: publishArtifactCallSchema,
        }),
        outputSchema: publishArtifact.output,
        ...toolMetadata,
      },
      (args, ctx) => this.publishArtifactTool.call(args, ctx.mcpReq.signal),
    );
    server.registerTool(
      remember.name,
      {
        title: 'Keep a note for the mission',
        description:
          'Keeps a note for the mission you are working on, so the agents that work on it later can read it. Give kind and the fields that kind needs: decision needs question and choice, problem needs whatBroke, tried, fixed and area, observation needs note and usefulWhen, handoff needs whereThingsStand and next. The text fields together hold at most 500 characters. The note is filed under the mission this session runs; give scope only when the session runs none. Waits up to 10 seconds. Returns saved with the noteId, refused with the reason and every issue, or queued when Dash has not decided yet; queued means it is not saved and may still be refused, so do not send it again. A call writes nothing when it has a problem. Every missing field is listed together first. One text field over 500 characters is reported as an input problem. A complete note whose text fields add up to more than 500 characters is refused with note-too-long.',
        inputSchema: new AdvertisedToolInput({ schema: rememberCallSchema }),
        outputSchema: remember.output,
        ...toolMetadata,
      },
      (args, ctx) => this.rememberTool.call(args, ctx.mcpReq.signal),
    );
    server.registerTool(
      recall.name,
      {
        title: 'Read the mission notes',
        description:
          'Reads the notes kept for the mission you are working on, from the copy the bench daemon holds on this machine. It does not call Dash, so the copy can be a few seconds behind. Give kind to read only decisions, problems, observations or handoffs. Returns found with fetchedAt and the notes, or unavailable with a reason: no-bench when this machine has no bench daemon, no-mission when the session runs no mission, or not-fetched-yet when the bench has not fetched the notes yet. Not fetched yet does not mean there are no notes; a found answer with no notes does.',
        inputSchema: new AdvertisedToolInput({ schema: recallCallSchema }),
        outputSchema: recall.output,
        ...toolMetadata,
      },
      (args) => this.recallTool.call(args),
    );
  }

  private registerServiceTool(server: McpServer): void {
    server.registerTool(
      addService.name,
      {
        title: 'Start a service for the task',
        description:
          "Starts an extra service beside this task's container: an optional service of the repository's stack file, or postgres (Postgres 18, user postgres, password dash) or redis (Redis 8, no password). It works only inside a task's container and refuses anywhere else. Give the service name and why you need it. Waits up to 90 seconds. Returns started with the host and port, refused with the reason, or queued when the bench has not answered; calling again for the same service later is safe. The service and its data are removed when the task ends or, in a chat, when the chat pauses; a resumed chat must ask again.",
        inputSchema: new AdvertisedToolInput({ schema: addServiceCallSchema }),
        outputSchema: addService.output,
        ...toolMetadata,
      },
      (args, ctx) => this.addServiceTool.call(args, ctx.mcpReq.signal),
    );
  }

  private registerReportTool(server: McpServer): void {
    server.registerTool(
      reportIssue.name,
      {
        title: 'Report a problem or suggest an improvement',
        description:
          'Tells the people who maintain your tools and setup about a problem or a possible improvement, such as a broken tool, a confusing skill, a gap in the sandbox or a slow install. Report something that cost real time or would trip the next agent, once per issue, then carry on with your work. It does not ask anyone for help: when you are blocked, use ask_human. Leave ordinary product bugs found in your work to the ticket or the tracker. Leave secrets out of every field, since nobody checks a report before it is sent. It works in any session. Waits up to 10 seconds. Returns saved with the reportId, refused with the reason and every issue, or queued when Dash has not decided yet; queued means it is not saved, so do not send it again. A call with a problem lists them all and writes nothing.',
        inputSchema: new AdvertisedToolInput({ schema: reportIssueCallSchema }),
        outputSchema: reportIssue.output,
        ...toolMetadata,
      },
      (args, ctx) => this.reportIssueTool.call(args, ctx.mcpReq.signal),
    );
  }
}
