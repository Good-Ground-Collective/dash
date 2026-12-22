import { z } from 'zod';

/** Who a transcript line is from: the owner, the agent's finished text, or a tool the agent ran. */
export const transcriptRoles = ['owner', 'agent', 'tool'] as const;

export const transcriptRoleSchema = z.enum(transcriptRoles);

export type TranscriptRole = z.infer<typeof transcriptRoleSchema>;

/** The longest text of one transcript line, in characters: 64 KiB. */
export const transcriptTextMax = 65_536;

/** The longest input of a tool line, in characters: 16 KiB. */
export const transcriptToolInputMax = 16_384;

/** The most images one message carries. */
export const chatMessageImagesMax = 10;

/** The most lines a bench stores in one call. */
export const transcriptBatchMax = 100;

/** The most lines one page of a transcript holds. */
export const transcriptPageMax = 200;
