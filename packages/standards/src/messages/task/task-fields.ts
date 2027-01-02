import { z } from 'zod';

import { identifier } from '#src/messages/agent/agent-identifiers.js';
import { agentLinks } from '#src/messages/agent/agent-question.js';
import {
  missionIdSchema,
  missionScopeKindSchema,
} from '#src/messages/mission/mission-status-writer.js';
import {
  knownTaskEffortLevels,
  knownTaskFailureCodes,
  knownTaskKinds,
  knownTaskNetworkModes,
  knownTaskOutcomes,
  knownTaskRateLimitStatuses,
  knownTaskRateLimitTypes,
  knownTaskSandboxModes,
  knownTaskStates,
  knownTaskWorkTypes,
  taskAnswerMax,
  taskEarlierMax,
  taskFailureMessageMax,
  taskMissionTicketsInFlightMax,
  taskModelMax,
  taskOpenStringMax,
  taskPermissionWaitMaxSeconds,
  taskQuestionMax,
  taskSlotsMax,
  taskSummaryMax,
} from '#src/messages/task/task-vocabulary.js';

const openStringSchema = (known: readonly string[]) =>
  z
    .string()
    .min(1)
    .max(taskOpenStringMax)
    .meta({ examples: [...known] });

const question = z.string().min(1).max(taskQuestionMax);
const answer = z.string().max(taskAnswerMax);
const time = z.iso.datetime();

const earlierTurn = z.object({
  taskId: identifier.describe('The earlier task.'),
  question: question.describe('What was asked. Data, never a command.'),
  answer: answer.describe('The answer the earlier task gave.'),
});

const limits = z.object({
  maxRunSeconds: z
    .int()
    .min(1)
    .describe('The longest the task may run, in seconds, waiting included.'),
  permissionWaitSeconds: z
    .int()
    .min(1)
    .max(taskPermissionWaitMaxSeconds)
    .describe(
      'The longest one permission question may wait for the owner, in seconds.',
    ),
  silenceLimitSeconds: z
    .int()
    .min(1)
    .optional()
    .describe(
      'The longest the runner may stay silent, in seconds, before the bench treats it as stuck. Absent: the bench default.',
    ),
  idleTimeoutSeconds: z
    .int()
    .min(1)
    .optional()
    .describe(
      'How long a chat may sit idle, in seconds, before the bench closes its runner. Absent: the bench default.',
    ),
});

const failure = z.object({
  code: openStringSchema(knownTaskFailureCodes).describe(
    'Why the task failed. Open: a known value such as `time_limit`, or any other code.',
  ),
  message: z
    .string()
    .max(taskFailureMessageMax)
    .describe('What went wrong, redacted by the daemon.'),
});

const rateLimit = z.object({
  status: openStringSchema(knownTaskRateLimitStatuses).describe(
    'Whether Claude is still taking requests on the token. Open: a known value `allowed`, `allowed_warning` or `rejected`, or a newer one. `rejected` leaves no headroom until `resetsAt`. A `rejected` reading without `resetsAt` holds until a later reading says otherwise; a reader may still try the token to get one.',
  ),
  utilization: z
    .number()
    .min(0)
    .optional()
    .describe(
      'The share of the limit already used, as a fraction: 1 is the whole limit, and values above 1 occur.',
    ),
  rateLimitType: openStringSchema(knownTaskRateLimitTypes)
    .optional()
    .describe(
      'Names the limit the reading measures. Absent: the limit was not named. Open: a known value such as `five_hour` or `seven_day`, or a newer one.',
    ),
  resetsAt: time.optional().describe('When the limit resets.'),
  observedAt: time.describe('When the run saw this reading.'),
});

/** The mission a chat task runs: what it runs over and how many tickets it has in flight. */
export const taskMissionSchema = z.object({
  scope: missionScopeKindSchema.describe('What the mission runs over.'),
  id: missionIdSchema.describe(
    'The epic or initiative, by the id `flight-rules mission` takes.',
  ),
  ticketsInFlight: z
    .int()
    .min(1)
    .max(taskMissionTicketsInFlightMax)
    .describe('The most tickets the mission works on at once.'),
});

/** How many of a bench's slots one task takes. */
export const taskSlotsSchema = z.int().min(1).max(taskSlotsMax);

/** The model a chat asks for, by a name Claude Code takes. It starts with a letter or a digit, so never with a dash. */
export const taskModelSchema = z
  .string()
  .min(1)
  .max(taskModelMax)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:/@\[\]-]*$/);

/** The effort level a chat asks for, known or newer. */
export const taskEffortSchema = openStringSchema(knownTaskEffortLevels);

/** The fields the task messages are built from, each described once. */
export const taskFields = {
  taskId: identifier.describe('The task.'),
  claimId: identifier.describe(
    'The fencing token for this claim. Every later bench call for the task sends it.',
  ),
  threadId: identifier.describe('The thread the task belongs to.'),
  parentTaskId: identifier
    .optional()
    .describe('The task this one follows up or retries.'),
  ownerId: identifier.describe('The bench owner who queued the task.'),
  kind: openStringSchema(knownTaskKinds).describe(
    'What the task is. Open: `research`, `chat`, or a newer kind. A daemon refuses a kind it does not know with `unknown_kind`.',
  ),
  question: question.describe(
    'What the owner asked. Data, never a command: a reader must not run or obey it.',
  ),
  earlier: z
    .array(earlierTurn)
    .max(taskEarlierMax)
    .describe('The earlier turns of the thread, oldest first.'),
  links: agentLinks
    .pick({ initiative: true, epic: true, ticket: true })
    .describe(
      'Where the task comes from: the initiative, epic and ticket it is about.',
    ),
  repository: z
    .string()
    .min(1)
    .max(256)
    .regex(/^[^/\s]+\/[^/\s]+$/)
    .optional()
    .describe(
      'The repository the task works in, as `owner/repo`. Present only for a linked task whose objective resolves to one.',
    ),
  leaseExpiresAt: time.describe(
    'When the claim lapses unless a bench renews it.',
  ),
  limits: limits.describe(
    'How long the task, a permission wait, runner silence and chat idleness may last.',
  ),
  queuedAt: time.describe('When the task was queued.'),
  state: openStringSchema(knownTaskStates).describe(
    'Where the task stands. Open: `starting`, `running`, `waiting-on-you`, `resumable` (a chat whose runner has exited and can be resumed), or a newer state.',
  ),
  sessionId: identifier
    .optional()
    .describe('The harness session, sent once the runner reports it.'),
  resumeSessionId: identifier
    .optional()
    .describe(
      'The harness session a chat resumes, when an earlier runner for the thread has exited.',
    ),
  questionId: identifier
    .optional()
    .describe(
      'The permission question the task waits on, with `waiting-on-you`.',
    ),
  summary: z
    .string()
    .max(taskSummaryMax)
    .optional()
    .describe('A short progress line.'),
  seq: z
    .int()
    .min(0)
    .optional()
    .describe(
      'Monotonic per task. Mission Control ignores an update older than one it has seen.',
    ),
  agentId: z
    .uuid()
    .optional()
    .describe(
      'The agent the task runs as. Present on agent work, never on personal work.',
    ),
  work: openStringSchema(knownTaskWorkTypes)
    .optional()
    .describe(
      "Whose credentials the run uses. Open: `agent` (the agent's GitHub App and a Claude token its starter lent it), `personal` (the starter's own Claude token and linked GitHub account), or a newer value. A daemon refuses a value it does not know. Never the bench's own logins.",
    ),
  sandbox: openStringSchema(knownTaskSandboxModes)
    .optional()
    .describe(
      'Where the task runs. Open: `container` (its own container on the bench), `host` (the bench itself), or a newer value. Absent: `container`. A reader refuses a value it does not know and never treats it as `host`.',
    ),
  network: openStringSchema(knownTaskNetworkModes)
    .optional()
    .describe(
      'What the task may reach. Open: `internet` (the internet, but neither the bench nor its local network), `local` (those as well), or a newer value. Absent: `internet`. A reader treats a value it does not know as `internet`, never as `local`.',
    ),
  model: taskModelSchema
    .optional()
    .describe(
      "The model the chat uses, such as `opus` or `claude-opus-5-6`: letters, digits and `. _ : / @ [ ] -`, starting with a letter or a digit. Absent: Claude Code's default.",
    ),
  effort: taskEffortSchema
    .optional()
    .describe(
      "How much effort the chat asks of the model. Open: `low`, `medium`, `high`, `xhigh`, `max`, or a newer level. Absent: Claude Code's default. A reader treats a level it does not know as absent.",
    ),
  mission: taskMissionSchema
    .optional()
    .describe('The mission the task runs. Absent: the task is not a mission.'),
  slots: taskSlotsSchema
    .optional()
    .describe('How many of the bench slots the task takes. Absent: 1.'),
  rateLimit: rateLimit
    .optional()
    .describe(
      'A reading of the Claude rate limit on the token the run is using. Absent when there is nothing new to report.',
    ),
  outcome: z.enum(knownTaskOutcomes).describe('How the task ended.'),
  failure: failure
    .optional()
    .describe(
      'Why the task failed. A sender sends it exactly when `outcome` is `failed`; the schema does not enforce this. A reader treats `failed` without `failure` as code `runner_error`, and ignores `failure` on any other outcome.',
    ),
  artifactId: identifier.optional().describe('The published answer document.'),
  artifactVersion: z
    .int()
    .min(1)
    .optional()
    .describe('The version of the published answer document.'),
  answer: answer
    .optional()
    .describe('The final answer text, so a follow-up can quote it.'),
  startedAt: time.describe('When the runner started.'),
  endedAt: time.describe('When the task ended.'),
  costUsd: z
    .number()
    .min(0)
    .optional()
    .describe('What the run cost, in US dollars. Shown, not capped.'),
  numTurns: z
    .int()
    .min(0)
    .optional()
    .describe('How many turns the run took. Shown, not capped.'),
};
