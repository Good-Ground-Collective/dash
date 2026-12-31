import { reportIssue } from '@good-ground-collective/agentic-communication-standards';
import type { z } from 'zod';

import { dashFilledFields } from '#src/contracts/dash-filled-fields.js';

/** The input `report_issue` is advertised with: the standards definition and the fields a hook fills in. */
export const reportIssueCallSchema = reportIssue.input.extend(dashFilledFields);

export type ReportIssueCall = z.output<typeof reportIssueCallSchema>;
