import type { ZodError } from 'zod';
import {
  type NeedsYouItem,
  needsYouItemSchema,
  type RawNeedsYouItem,
} from '#lib/needs-you/needs-you-contracts.ts';

/** Reads the items of Mission Control's Needs you list one at a time, so an item of a kind this build was not written for is skipped and logged while every other item still shows. A newer Mission Control may send such a kind. An item of a known kind whose body is malformed is not skipped: it fails the whole read with a `ZodError`, as a broken contract should. */
export class KnownNeedsYouItems {
  static of(items: readonly RawNeedsYouItem[]): NeedsYouItem[] {
    return items.flatMap((item) => {
      const read = needsYouItemSchema.safeParse(item);
      if (read.success) return [read.data];
      if (!KnownNeedsYouItems.namesUnknownKind(read.error)) throw read.error;

      console.warn(
        `Skipped a Needs you item of the unknown kind "${item.kind}"`,
      );
      return [];
    });
  }

  private static namesUnknownKind(refusal: ZodError): boolean {
    return refusal.issues.some(
      (issue) =>
        issue.code === 'invalid_union' &&
        issue.path.length === 1 &&
        issue.path[0] === 'kind',
    );
  }
}
