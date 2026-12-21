import type { z } from 'zod';

export type ParsedLine<T> =
  { success: true; data: T } | { success: false; reason: string };

export interface JsonLineParser {
  /** Decodes one JSON line and validates it against `schema`. */
  parse<T>(schema: z.ZodType<T>, line: string): ParsedLine<T>;
}

export class ZodJsonLineParser implements JsonLineParser {
  parse<T>(schema: z.ZodType<T>, line: string): ParsedLine<T> {
    let decoded;
    try {
      decoded = JSON.parse(line);
    } catch {
      return { success: false, reason: 'the line is not valid JSON' };
    }
    const parsed = schema.safeParse(decoded);
    return parsed.success
      ? { success: true, data: parsed.data }
      : { success: false, reason: parsed.error.message };
  }
}
