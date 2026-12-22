import { z } from 'zod';

const statusLabelPattern = /^\s*status\s*:\s*(?<suffix>\S.*?)\s*$/iu;

/**
 * The suffix of every `status:` label, spelled as words: `status:in-progress` gives
 * `in progress`. Any `status:` label counts, so a renamed one still reads as its suffix.
 */
export const githubStatusLabelsSchema = z.array(z.string()).transform((names) =>
  names.flatMap((name) => {
    const suffix = statusLabelPattern.exec(name)?.groups?.['suffix'];
    return suffix === undefined ? [] : [suffix.replace(/[\s_-]+/gu, ' ')];
  }),
);
