import { z } from 'zod';

import { benchTaskParamsSchema } from '#src/tasks/contracts/bench-task-routes.ts';
import { taskParamsSchema } from '#src/tasks/contracts/task-routes.ts';
import { taskImageIssues } from '#src/tasks/images/contracts/task-image.ts';
import { taskImageMediaTypeSchema } from '#src/tasks/images/definitions/task-image-limits/task-image-limits.ts';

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

export const taskImageIssueSchema = z.enum(taskImageIssues);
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
