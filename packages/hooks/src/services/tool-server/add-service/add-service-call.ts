import { addService } from '@good-ground-collective/agentic-communication-standards';
import type { z } from 'zod';

import { dashFilledFields } from '#src/contracts/dash-filled-fields.js';

/** The input `add_service` is advertised with: the standards definition and the fields a hook fills in. */
export const addServiceCallSchema = addService.input.extend(dashFilledFields);

export type AddServiceCall = z.output<typeof addServiceCallSchema>;
