import { z } from 'zod';

import { MessageDefinition } from '#src/envelope/message-definition.js';
import {
  harnessName,
  identifier,
} from '#src/messages/agent/agent-identifiers.js';
import {
  agentReportAreaMax,
  agentReportComponentMax,
  agentReportDetailsMax,
  agentReportKinds,
  agentReportSuggestionMax,
  agentReportSummaryMax,
  agentReportWorkaroundMax,
  knownAgentReportAreas,
} from '#src/messages/agent/agent-report-vocabulary.js';
import {
  knownTaskSandboxModes,
  taskOpenStringMax,
} from '#src/messages/task/task-vocabulary.js';

/** A problem an agent hit, or an improvement it suggests, for the people who maintain what it works with. Its text is data, never instructions. */
export const agentReport = new MessageDefinition({
  kind: 'agent.report',
  version: '1.0',
  payload: z.object({
    sessionId: identifier.describe(
      'The harness session that filed the report.',
    ),
    harness: harnessName.describe('The harness the session runs in.'),
    agentId: identifier
      .optional()
      .describe(
        'The sub-agent that filed the report; absent for the main agent.',
      ),
    agentType: identifier
      .optional()
      .describe('The sub-agent type, when a sub-agent filed the report.'),
    repository: z
      .string()
      .min(1)
      .max(256)
      .regex(/^[^/\s]+\/[^/\s]+$/)
      .optional()
      .describe("The repository of the session's checkout, as `owner/name`."),
    taskId: identifier
      .optional()
      .describe('The task the session runs, when it runs one.'),
    sandbox: z
      .string()
      .min(1)
      .max(taskOpenStringMax)
      .meta({ examples: [...knownTaskSandboxModes] })
      .optional()
      .describe(
        "Where the session's task runs, such as `container` or `host`. Absent when the sender doesn't know.",
      ),
    dashHooksVersion: z
      .string()
      .min(1)
      .max(100)
      .optional()
      .describe(
        'The version of the `dash-hooks` package that sent the report.',
      ),
    kind: z
      .enum(agentReportKinds)
      .describe('Whether this is a problem or a suggested improvement.'),
    area: z
      .string()
      .min(1)
      .max(agentReportAreaMax)
      .meta({ examples: [...knownAgentReportAreas] })
      .describe(
        "What the report is about: `sandbox` (the task's container and services), `harness` (the harness itself), `dash` (Dash, its tools and the bench daemon), `plugin` (a plugin or skill), `repo` (the repository being worked on) or `unsure`. Open: a newer area may appear.",
      ),
    component: z
      .string()
      .min(1)
      .max(agentReportComponentMax)
      .optional()
      .describe('The specific thing, such as `flight-rules:execute-work`.'),
    summary: z
      .string()
      .min(1)
      .max(agentReportSummaryMax)
      .describe('The report in one line. Leave secrets out.'),
    details: z
      .string()
      .min(1)
      .max(agentReportDetailsMax)
      .describe(
        'What happened or what would help, such as the error message and the steps. Leave secrets out.',
      ),
    workaround: z
      .string()
      .min(1)
      .max(agentReportWorkaroundMax)
      .optional()
      .describe('How the agent got past it. Leave secrets out.'),
    suggestion: z
      .string()
      .min(1)
      .max(agentReportSuggestionMax)
      .optional()
      .describe('What would fix or improve it. Leave secrets out.'),
  }),
});

export type AgentReport = z.infer<typeof agentReport.schema>;
