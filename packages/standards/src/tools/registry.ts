import { askHuman } from '#src/tools/ask-human.js';
import { getAnswer } from '#src/tools/get-answer.js';
import { publishArtifact } from '#src/tools/publish-artifact.js';

/** Every tool with its current input, output and version. The JSON Schema generator walks this list. */
export const toolRegistry = [askHuman, getAnswer, publishArtifact] as const;

export type RegisteredTool = (typeof toolRegistry)[number];
