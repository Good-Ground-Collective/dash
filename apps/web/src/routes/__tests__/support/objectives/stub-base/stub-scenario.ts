import { z } from 'zod';

/** The states `ObjectivesStub` can be put in. */
export const scenarioSchema = z.enum([
  'not-connected',
  'first-sync',
  'empty',
  'populated',
  'with-jira',
  'dash-v1',
  'overview',
  'overview-truncated',
  'sync-error',
  'failing',
]);

export type Scenario = z.infer<typeof scenarioSchema>;
