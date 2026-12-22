import { z } from 'zod';

import { appIdPattern } from '#lib/server/app-site-association/app-site-association-props.ts';

/** Splits a comma-separated value into trimmed, ordered entries, sorting the well-formed App IDs from the rejected ones. Blank entries are ignored. */
export const appIdListSchema = z.string().transform((raw) => {
  const entries = raw
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '');
  return {
    appIds: entries.filter((entry) => appIdPattern.test(entry)),
    rejected: entries.filter((entry) => !appIdPattern.test(entry)),
  };
});
