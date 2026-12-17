import { publishArtifact } from '@good-ground-collective/agentic-communication-standards';
import type { z } from 'zod';

import { dashFilledFields } from '#src/contracts/dash-filled-fields.js';

/** The input `publish_artifact` is advertised with: the standards definition and the fields a hook fills in. */
export const publishArtifactCallSchema =
  publishArtifact.input.extend(dashFilledFields);

export type PublishArtifactCall = z.output<typeof publishArtifactCallSchema>;
