import { z } from 'zod';

/** An HTTP error from GitHub, whose status is GitHub's and not the answer to give the bench. */
export const githubFailureSchema = z.object({ status: z.number() });
