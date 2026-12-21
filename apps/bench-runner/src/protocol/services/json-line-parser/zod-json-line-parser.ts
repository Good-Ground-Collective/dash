import { z } from 'zod';

import type { ParsedLine } from '#src/protocol/definitions/parsed-line/parsed-line.ts';
import type { JsonLineParser } from '#src/protocol/services/json-line-parser/json-line-parser.ts';

const notJsonReason = 'the line is not valid JSON';

export class ZodJsonLineParser implements JsonLineParser {
  parse<T>(schema: z.ZodType<T>, line: string): ParsedLine<T> {
    const lineSchema = z
      .string()
      .transform((text, ctx) => {
        try {
          return JSON.parse(text);
        } catch {
          ctx.addIssue({ code: 'custom', message: notJsonReason });
          return z.NEVER;
        }
      })
      .pipe(schema);

    const parsed = lineSchema.safeParse(line);

    if (parsed.success) {
      return { success: true, data: parsed.data };
    }

    const [first] = parsed.error.issues;
    return {
      success: false,
      reason:
        first?.message === notJsonReason ? notJsonReason : parsed.error.message,
    };
  }
}
