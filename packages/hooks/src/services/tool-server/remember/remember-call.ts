import { remember } from '@good-ground-collective/agentic-communication-standards';
import type { z } from 'zod';

import { dashFilledFields } from '#src/contracts/dash-filled-fields.js';

/** The input `remember` is advertised with: the standards definition and the fields a hook fills in. */
export const rememberCallSchema = remember.input.extend(dashFilledFields);

export type RememberCall = z.output<typeof rememberCallSchema>;
