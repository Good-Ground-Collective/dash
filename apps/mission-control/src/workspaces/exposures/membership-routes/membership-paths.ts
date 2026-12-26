import { z } from 'zod';

import { WorkspaceMemberNotFoundError } from '#src/workspaces/errors.ts';

export const workspacePathSchema = z.object({ id: z.string() });
export const memberPathSchema = workspacePathSchema.extend({
  userId: z.string(),
});

export const storedIdSchema = z.uuid().transform((id) => id.toLowerCase());

/** What the paths of the membership routes name. */
export class MembershipPaths {
  /** The id of the member a path names, as stored. Throws `WorkspaceMemberNotFoundError` for one that names nobody. */
  static memberId(named: string): string {
    const id = storedIdSchema.safeParse(named);
    if (!id.success) {
      throw new WorkspaceMemberNotFoundError();
    }
    return id.data;
  }
}

/** The signed-in person and the workspace named in the path, which they are a member of. */
export interface PathMember {
  userId: string;
  workspaceId: string;
}
