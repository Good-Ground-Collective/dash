import type { Priority } from '@dash/integrations-core';
import { z } from 'zod';

const priorityPattern = /^\s*P(?<rank>[123])\b/iu;
const priorities: readonly Priority[] = ['P1', 'P2', 'P3'];

/** `P1`, `P2` or `P3` from the start of a name, such as a `P1` label or a `P2 - Soon` option. */
export const githubPriorityNameSchema = z
  .string()
  .transform((name): Priority | null => {
    const rank = priorityPattern.exec(name)?.groups?.['rank'];
    return rank === undefined ? null : (priorities[Number(rank) - 1] ?? null);
  });
