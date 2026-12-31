import { agentAnswer } from '#src/messages/agent/agent-answer.js';
import { agentArtifact } from '#src/messages/agent/agent-artifact.js';
import { agentHeartbeat } from '#src/messages/agent/agent-heartbeat.js';
import { agentQuestion } from '#src/messages/agent/agent-question.js';
import { agentReport } from '#src/messages/agent/agent-report.js';
import { agentStop } from '#src/messages/agent/agent-stop.js';
import { artifactComment } from '#src/messages/artifact-comment.js';
import { artifactStatus } from '#src/messages/artifact-status.js';
import { benchCommand } from '#src/messages/bench-command.js';
import { benchCommandResult } from '#src/messages/bench-command-result.js';
import { benchConfig } from '#src/messages/bench-config.js';
import { benchHarnesses } from '#src/messages/bench-harnesses.js';
import { benchInfo } from '#src/messages/bench-info.js';
import { benchMetrics } from '#src/messages/bench-metrics.js';
import { benchProcesses } from '#src/messages/bench-processes.js';
import { examplePing } from '#src/messages/example.js';
import {
  missionDecision,
  missionHandoff,
  missionObservation,
  missionProblem,
} from '#src/messages/mission/mission-notes.js';
import { missionStatus } from '#src/messages/mission/mission-status.js';
import { sandboxServiceReply } from '#src/messages/sandbox/service-reply.js';
import { sandboxServiceRequest } from '#src/messages/sandbox/service-request.js';
import {
  taskAssigned,
  taskResult,
  taskUpdate,
} from '#src/messages/task/task-messages.js';

/** Every message kind with its current schema and version. The JSON Schema generator walks this list. */
export const messageRegistry = [
  examplePing,
  agentHeartbeat,
  agentQuestion,
  agentAnswer,
  agentArtifact,
  agentStop,
  agentReport,
  artifactComment,
  artifactStatus,
  missionStatus,
  missionDecision,
  missionProblem,
  missionObservation,
  missionHandoff,
  taskAssigned,
  taskUpdate,
  taskResult,
  benchInfo,
  benchMetrics,
  benchProcesses,
  benchHarnesses,
  benchConfig,
  benchCommand,
  benchCommandResult,
  sandboxServiceRequest,
  sandboxServiceReply,
] as const;

export type RegisteredMessage = (typeof messageRegistry)[number];
