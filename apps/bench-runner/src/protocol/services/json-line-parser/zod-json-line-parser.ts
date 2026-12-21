import type { z } from 'zod';

import type {
  JsonLineParser,
  ParsedLine,
} from '#src/protocol/services/json-line-parser/json-line-parser.ts';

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
