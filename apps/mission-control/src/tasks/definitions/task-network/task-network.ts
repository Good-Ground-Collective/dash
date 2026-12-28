import { knownTaskNetworkModes } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

export const taskNetworkSchema = z.enum(knownTaskNetworkModes);

export type TaskNetwork = z.infer<typeof taskNetworkSchema>;

/** A stored value that is not exactly `local` never opens the local network. */
export const storedTaskNetworkSchema = taskNetworkSchema.catch('internet');
