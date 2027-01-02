import { z } from 'zod';

/** A repository a person picks, as `owner/name`. */
export const pickedRepositorySchema = z.string().min(1).max(200);
