import type { z } from 'zod';

export type ParsedLine<T> =
  { success: true; data: T } | { success: false; reason: string };

export interface JsonLineParser {
  /** Decodes one JSON line and validates it against `schema`. */
  parse<T>(schema: z.ZodType<T>, line: string): ParsedLine<T>;
}
