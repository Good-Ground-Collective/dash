import { recall } from '@good-ground-collective/agentic-communication-standards';
import type { z } from 'zod';

import { dashFilledFields } from '#src/contracts/dash-filled-fields.js';

/** The input `recall` is advertised with: the standards definition and the fields a hook fills in. */
export const recallCallSchema = recall.input.extend(dashFilledFields);

export type RecallCall = z.output<typeof recallCallSchema>;
