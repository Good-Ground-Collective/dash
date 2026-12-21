import type { z } from 'zod';

import type { ParsedLine } from '#src/protocol/definitions/parsed-line/parsed-line.ts';

export interface JsonLineParser {
  /** Decodes one JSON line and validates it against `schema`. */
  parse<T>(schema: z.ZodType<T>, line: string): ParsedLine<T>;
}
