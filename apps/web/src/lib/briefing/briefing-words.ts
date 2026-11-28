import type { BriefingParagraph } from '#lib/api/briefings/briefing-contracts.ts';

const closingStart = /^[.,;:!?)\]}'’”»…]/u;
const openingEnd = /[([{‘“«]$/u;

/** A segment of a paragraph with whether a single space is shown before it, outside any link. */
export interface BriefingWord {
  text: string;
  href: string | null;
  spaceBefore: boolean;
}

/** The words of a briefing paragraph as they are shown. A space goes between two segments that meet with no whitespace on either side, except before closing punctuation and after an opening bracket or quote, so briefings stored without spaces read correctly. */
export class BriefingWords {
  static of(paragraph: BriefingParagraph): BriefingWord[] {
    return paragraph.map((segment, index) => ({
      ...segment,
      spaceBefore: BriefingWords.needsSpace(
        paragraph[index - 1]?.text,
        segment.text,
      ),
    }));
  }

  private static needsSpace(
    previous: string | undefined,
    next: string,
  ): boolean {
    return (
      previous !== undefined &&
      previous !== '' &&
      next !== '' &&
      !/\s$/u.test(previous) &&
      !/^\s/u.test(next) &&
      !closingStart.test(next) &&
      !openingEnd.test(previous)
    );
  }
}
