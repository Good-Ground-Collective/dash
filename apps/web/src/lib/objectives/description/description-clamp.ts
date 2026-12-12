/** The vertical extent of one piece of rendered text, in viewport pixels. */
export interface TextBox {
  top: number;
  bottom: number;
}

/** What the rendered text says about clamping: nothing to measure, short enough to show whole, or longer than the lines allowed, with the height that ends the last allowed line. */
export type ClampReading =
  | { kind: 'unmeasured' }
  | { kind: 'fits' }
  | { kind: 'overflows'; height: number };

/**
 * Finds where a collapsed description should end by reading the line boxes the browser laid out, so inline spans, lists, wrapped words and block gaps all count as the lines a reader sees, with no model of how blocks wrap.
 */
export class DescriptionClamp {
  /** Reads the text rects inside `body` and says where its `maxLines`th line ends, relative to the top of `body`. */
  static read(props: { body: HTMLElement; maxLines: number }): ClampReading {
    const { body, maxLines } = props;
    const lineHeight = Number.parseFloat(getComputedStyle(body).lineHeight);
    const boxes = DescriptionClamp.textBoxes(body);

    if (boxes.length === 0 || Number.isNaN(lineHeight)) {
      return { kind: 'unmeasured' };
    }

    const lines = DescriptionClamp.lines({ boxes, lineHeight });
    const last = lines[maxLines - 1];

    if (lines.length <= maxLines || last === undefined) {
      return { kind: 'fits' };
    }

    return {
      kind: 'overflows',
      height: last.bottom - body.getBoundingClientRect().top,
    };
  }

  /** Groups text boxes into the visual lines they sit on, top to bottom. A box joins a line when its centre lies within half a line of that line's first box, so a smaller inline code span or a bold run on the same line merges with the text beside it. */
  static lines(props: {
    boxes: readonly TextBox[];
    lineHeight: number;
  }): TextBox[] {
    const centre = (box: TextBox): number => (box.top + box.bottom) / 2;
    const sorted = props.boxes.toSorted(
      (left, right) => centre(left) - centre(right),
    );
    const lines: TextBox[] = [];
    let anchor = Number.NEGATIVE_INFINITY;

    for (const box of sorted) {
      const line = lines.at(-1);
      if (line === undefined || centre(box) - anchor >= props.lineHeight / 2) {
        lines.push({ top: box.top, bottom: box.bottom });
        anchor = centre(box);
      } else {
        line.top = Math.min(line.top, box.top);
        line.bottom = Math.max(line.bottom, box.bottom);
      }
    }

    return lines;
  }

  /** One box per fragment of rendered text, a wrapped text node giving one per line. Whitespace-only nodes and empty rects are left out. */
  private static textBoxes(body: HTMLElement): TextBox[] {
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    const boxes: TextBox[] = [];

    for (
      let node = walker.nextNode();
      node !== null;
      node = walker.nextNode()
    ) {
      if (node.textContent?.trim() === '') {
        continue;
      }
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) {
        if (rect.height > 0 && rect.width > 0) {
          boxes.push({ top: rect.top, bottom: rect.bottom });
        }
      }
    }

    return boxes;
  }
}
