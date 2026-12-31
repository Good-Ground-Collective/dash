import { addService } from '#src/tools/add-service.js';
import { askHuman } from '#src/tools/ask-human.js';
import { getAnswer } from '#src/tools/get-answer.js';
import { recall } from '#src/tools/recall.js';
import { remember } from '#src/tools/remember.js';
import { reportIssue } from '#src/tools/report-issue.js';
import { publishArtifact } from '#src/tools/publish-artifact.js';

/** Every tool with its current input, output and version. The JSON Schema generator walks this list. */
export const toolRegistry = [
  askHuman,
  getAnswer,
  publishArtifact,
  remember,
  recall,
  addService,
  reportIssue,
] as const;

export type RegisteredTool = (typeof toolRegistry)[number];
