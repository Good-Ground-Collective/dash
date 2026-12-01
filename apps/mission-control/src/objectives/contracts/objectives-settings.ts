import { z } from 'zod';

const showValues = ['parked', 'done'] as const;
const priorityValues = ['P1', 'P2', 'P3', 'none'] as const;
const dueValues = ['overdue', 'week', 'later', 'none'] as const;

/**
 * The /objectives filter a person last chose, in the web page's own terms: the closed statuses
 * to show, and the priorities, due buckets and trackers to narrow to.
 */
export const objectivesFilterSchema = z.object({
  show: z
    .array(z.enum(showValues))
    .describe('Statuses shown besides active. Empty hides both.'),
  priority: z
    .array(z.enum(priorityValues))
    .describe(
      'Priorities to narrow to, `none` for objectives without one. Empty shows every priority.',
    ),
  due: z
    .array(z.enum(dueValues))
    .describe('Due buckets to narrow to. Empty shows every bucket.'),
  source: z
    .array(z.string().min(1).max(100))
    .max(20)
    .describe('Tracker providers to narrow to. Empty shows every tracker.'),
});

export type ObjectivesFilter = z.infer<typeof objectivesFilterSchema>;

const knownValuesSchema = <T extends string>(allowed: readonly T[]) =>
  z
    .array(z.string())
    .catch([])
    .transform((values) => allowed.filter((value) => values.includes(value)));

const lenientSources = z
  .array(z.string().min(1).max(100))
  .catch([])
  .transform((values) => [...new Set(values)].sort().slice(0, 20));

/**
 * Reads a filter from anything a client or the database holds. A field that is missing or
 * not a list reads as no choice, and values the page doesn't know are dropped.
 */
export const objectivesFilterReading = z
  .object({
    show: knownValuesSchema(showValues),
    priority: knownValuesSchema(priorityValues),
    due: knownValuesSchema(dueValues),
    source: lenientSources,
  })
  .catch({ show: [], priority: [], due: [], source: [] });

export const objectivesFilterBodySchema = z.looseObject({});
