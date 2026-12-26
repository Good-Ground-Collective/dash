import { z } from 'zod';

export const workspacePathSchema = z.object({ id: z.string() });
export const memberPathSchema = workspacePathSchema.extend({
  userId: z.string(),
});

export const storedIdSchema = z.uuid().transform((id) => id.toLowerCase());

/** The signed-in person and the workspace named in the path, which they are a member of. */
export interface PathMember {
  userId: string;
  workspaceId: string;
}
