import { z } from 'zod';

const canonicalSchema: z.ZodType<string, unknown> = z.lazy(() =>
  z.union([
    z.array(canonicalSchema).transform((items) => `[${items.join(',')}]`),
    z.record(z.string(), canonicalSchema).transform(
      (entries) =>
        `{${Object.entries(entries)
          .sort(([left], [right]) => (left < right ? -1 : 1))
          .map(([key, value]) => `${JSON.stringify(key)}:${value}`)
          .join(',')}}`,
    ),
    z.json().transform((value) => JSON.stringify(value)),
  ]),
);

/** JSON text with object keys in order, so equal values always give equal text. */
export class JsonCanonicalText {
  static of(value: z.output<ReturnType<typeof z.json>>): string {
    return canonicalSchema.parse(value);
  }
}
