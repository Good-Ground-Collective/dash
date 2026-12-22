import { z } from 'zod';

import { benchTaskParamsSchema } from '#src/tasks/contracts/bench-task-routes.ts';
import { taskParamsSchema } from '#src/tasks/contracts/task-routes.ts';
import {
  type TaskImageMediaType,
  taskImageMediaTypeSchema,
} from '#src/tasks/images/definitions/task-image-limits/task-image-limits.ts';

const sha256Schema = z
  .string()
  .regex(/^[0-9a-f]{64}$/)
  .describe(
    'The lowercase hex sha256 digest of the image. It is also the image id a message names.',
  );

export const taskImageParamsSchema = taskParamsSchema.extend({
  sha256: sha256Schema,
});

export const benchTaskImageParamsSchema = benchTaskParamsSchema.extend({
  sha256: sha256Schema,
});

export const benchTaskImageQuerySchema = z.object({
  claimId: z.uuid().describe('The claim the bench was given for the task.'),
});

export const taskImageIssueSchema = z.enum([
  'too-large',
  'hash-mismatch',
  'unsupported-media-type',
]);

export type TaskImageIssue = z.infer<typeof taskImageIssueSchema>;

export const taskImageStoredSchema = z.object({
  id: z
    .string()
    .describe('What a message names to attach the image: the sha256.'),
  sha256: z.string(),
  bytes: z.int(),
  mediaType: taskImageMediaTypeSchema,
});

export const taskImageRefusedSchema = z.object({
  issue: taskImageIssueSchema.describe(
    '`too-large` is over 5 MiB, `hash-mismatch` is an image that does not hash to the path, and `unsupported-media-type` is anything but a PNG, JPEG or WebP image.',
  ),
  message: z.string(),
});

/** An image the owner sent for one of their tasks. */
export interface TaskImage {
  id: string;
  ownerUserId: string;
  taskId: string;
  sha256: string;
  mediaType: TaskImageMediaType;
  bytes: number;
  objectKey: string;
  createdAt: Date;
}

export type NewTaskImage = Omit<TaskImage, 'id' | 'createdAt'>;

/** How an upload ended: kept for the first time, already held for the task, or refused for the issue it names. */
export type TaskImageUploadResult =
  | { outcome: 'created' | 'duplicate'; image: TaskImage }
  | { outcome: 'refused'; issue: TaskImageIssue; message: string };
