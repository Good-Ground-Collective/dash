/** Keeps provider and agent text short enough for the snapshot. */
export class BriefingText {
  /** `value` as it is when it fits in `limit` characters, otherwise cut to fit with an ellipsis, never leaving half of an astral character. */
  static cap(value: string, limit: number): string {
    if (value.length <= limit) {
      return value;
    }

    const cut = BriefingText.isHighSurrogate(value.charCodeAt(limit - 2))
      ? limit - 2
      : limit - 1;
    return `${value.slice(0, cut)}…`;
  }

  static capped(
    value: string | null | undefined,
    limit: number,
  ): string | null {
    return value === null || value === undefined
      ? null
      : BriefingText.cap(value, limit);
  }

  private static isHighSurrogate(codeUnit: number): boolean {
    return codeUnit >= 0xd800 && codeUnit <= 0xdbff;
  }
}
