const closingStart = /^[.,;:!?)\]}'’”»…]/u;
const openingEnd = /[([{‘“«]$/u;

/** Puts back the spaces a model leaves out between the segments of a sentence or paragraph. A space goes between two segments that meet with no whitespace on either side, except before closing punctuation and after an opening bracket or quote. The space is written beside plain text where it can, so it never sits inside a link; between two links it ends the earlier one. */
export class BriefingSegmentSpacing {
  static apply<T extends { text: string; url?: string | null }>(
    segments: readonly T[],
  ): T[] {
    const spaced = segments.map((segment) => ({ ...segment }));
    for (let index = 1; index < spaced.length; index += 1) {
      const previous = spaced[index - 1];
      const next = spaced[index];
      if (previous === undefined || next === undefined) continue;
      if (!BriefingSegmentSpacing.needsSpace(previous.text, next.text)) {
        continue;
      }

      if (BriefingSegmentSpacing.isPlain(next)) {
        next.text = ` ${next.text}`;
      } else {
        previous.text = `${previous.text} `;
      }
    }
    return spaced;
  }

  private static needsSpace(previous: string, next: string): boolean {
    return (
      previous !== '' &&
      next !== '' &&
      !/\s$/u.test(previous) &&
      !/^\s/u.test(next) &&
      !closingStart.test(next) &&
      !openingEnd.test(previous)
    );
  }

  private static isPlain(segment: { url?: string | null }): boolean {
    return segment.url === undefined || segment.url === null;
  }
}
