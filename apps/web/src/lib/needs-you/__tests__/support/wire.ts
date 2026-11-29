import type { NeedsYouItem } from '#lib/needs-you/needs-you-contracts.ts';

export class Wire {
  static frame(item: NeedsYouItem): string {
    return JSON.stringify({
      ...item,
      openedAt: item.openedAt.toISOString(),
      resolvedAt: item.resolvedAt?.toISOString() ?? null,
    });
  }
}
