import type { TaskImageMediaType } from '#src/tasks/images/definitions/task-image-limits/task-image-limits.ts';

/** Why an upload is refused. */
export const taskImageIssues = [
  'too-large',
  'hash-mismatch',
  'unsupported-media-type',
] as const;

export type TaskImageIssue = (typeof taskImageIssues)[number];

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
