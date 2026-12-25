import { z } from 'zod';

import { missionWaveLimit } from '#src/messages/mission/mission-vocabulary.js';

/** A planned wave as flight-rules writes it; the reader takes the same bounds. */
export const missionPlannedWaveSchema = z
  .number()
  .int()
  .min(0)
  .max(missionWaveLimit)
  .describe(
    'The wave the ticket was planned in, counted over all tickets, finished ones included; a ticket in or behind a dependency cycle is one past the last planned wave.',
  );
