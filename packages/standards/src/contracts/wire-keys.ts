import { z } from 'zod';

/** A snake_case string type as its camelCase spelling. */
type CamelCase<Key> = Key extends `${infer Head}_${infer Tail}`
  ? `${Head}${Capitalize<CamelCase<Tail>>}`
  : Key;

/** An object type with its snake_case keys renamed to camelCase. Only the top level is renamed; nested values come from their own schemas. */
export type CamelKeys<Value> = {
  [Key in keyof Value as CamelCase<Key>]: Value[Key];
};

/** The fields of a wire object, each a Zod schema under its wire key. */
type WireFields = NonNullable<Parameters<typeof z.strictObject>[0]>;

/** Builds the Zod objects of a contract whose wire keys are snake_case. The input stays the wire shape, which is what the JSON Schema describes, and the parsed output has camelCase keys. */
export class WireKeys {
  /** `z.strictObject`: an unknown key is rejected before any key is renamed. */
  static strictObject<Fields extends WireFields>(fields: Fields) {
    return z
      .strictObject(fields)
      .transform((value) => WireKeys.rename(value, Object.keys(fields)));
  }

  /** `z.looseObject`: keys the fields do not name pass through unchanged. */
  static looseObject<Fields extends WireFields>(fields: Fields) {
    return z
      .looseObject(fields)
      .transform((value) => WireKeys.rename(value, Object.keys(fields)));
  }

  static camelCase(key: string): string {
    return key.replace(/_([a-z0-9])/g, (_match, letter: string) =>
      letter.toUpperCase(),
    );
  }

  /** Renames the known keys to camelCase. A passthrough key spelled like a renamed key is dropped, so the validated wire value always wins. */
  private static rename<Parsed extends z.output<z.ZodObject>>(
    value: Parsed,
    knownKeys: readonly string[],
  ): CamelKeys<Parsed> {
    const known = new Set(knownKeys);
    const renamed = new Set(knownKeys.map((key) => WireKeys.camelCase(key)));

    // SAFETY: only keys the fields name are renamed, and each rename is the camelCase spelling `CamelKeys` types.
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => known.has(key) || !renamed.has(key))
        .map(([key, entry]) => [
          known.has(key) ? WireKeys.camelCase(key) : key,
          entry,
        ]),
    ) as CamelKeys<Parsed>;
  }
}
