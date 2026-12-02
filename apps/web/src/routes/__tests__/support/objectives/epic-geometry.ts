import type { Locator } from '@playwright/test';

export interface EpicGeometry {
  title: string;
  hasChip: boolean;
  chipInSlot: boolean;
  chipBesideTitle: boolean;
  rowHeight: number;
  titleX: number;
  trackX: number | undefined;
  countX: number | undefined;
}

/**
 * Browser-measured layout of the objectives tree: epic rows (chip, title,
 * height), progress tracks, actions-button position, and an initiative's
 * count text.
 */
export class EpicGeometries {
  static async measure(
    panel: Locator,
    initiative?: string,
  ): Promise<EpicGeometry[]> {
    const lists =
      initiative === undefined
        ? '[aria-label^="Epics in"]'
        : `[aria-label="Epics in ${initiative}"]`;
    return panel.locator(`${lists} > li`).evaluateAll((items) =>
      items.map((item) => {
        const title = item.querySelector('.title');
        const titleBox = title?.getBoundingClientRect();
        const slotBox = item
          .querySelector('.priority')
          ?.getBoundingClientRect();
        const chipBox = item
          .querySelector('.priority .chip')
          ?.getBoundingClientRect();
        return {
          title: title?.textContent.trim() ?? '',
          hasChip: chipBox !== undefined,
          chipInSlot:
            chipBox !== undefined &&
            slotBox !== undefined &&
            chipBox.left >= slotBox.left &&
            chipBox.right <= slotBox.right,
          chipBesideTitle:
            chipBox !== undefined &&
            titleBox !== undefined &&
            titleBox.left >= chipBox.right &&
            titleBox.top < chipBox.bottom,
          rowHeight: Math.round(item.getBoundingClientRect().height),
          titleX: titleBox?.x ?? Number.NaN,
          trackX: item.querySelector('.track')?.getBoundingClientRect().x,
          countX: item
            .querySelector('.progress .counts, .progress .plain')
            ?.getBoundingClientRect().x,
        };
      }),
    );
  }

  /** How many lines the element's text runs over. */
  static async lineCount(node: Locator): Promise<number> {
    return node.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return new Set(
        Array.from(range.getClientRects(), (rect) => Math.round(rect.top)),
      ).size;
    });
  }

  /** The title's computed font weight and colour in the epic's summary row. */
  static async titleStyle(
    panel: Locator,
    title: string,
  ): Promise<{ weight: number; color: string }> {
    return panel
      .getByRole('button')
      .filter({ hasText: title })
      .locator('.title')
      .evaluate((node) => {
        const style = getComputedStyle(node);
        return { weight: Number(style.fontWeight), color: style.color };
      });
  }

  /** One epic's geometry, by title. */
  static async of(
    panel: Locator,
    title: string,
  ): Promise<EpicGeometry | undefined> {
    const all = await EpicGeometries.measure(panel);
    return all.find((candidate) => candidate.title === title);
  }

  /** How many progress tracks there are, and how many distinct left edges and widths they have. */
  static async trackLayout(
    panel: Locator,
  ): Promise<{ count: number; lefts: number; widths: number }> {
    const boxes = await panel
      .locator('[aria-label^="Epics in"] > li .track')
      .evaluateAll((nodes) =>
        nodes.map((node) => {
          const box = node.getBoundingClientRect();
          return { x: box.x, width: box.width };
        }),
      );
    return {
      count: boxes.length,
      lefts: new Set(boxes.map((box) => box.x)).size,
      widths: new Set(boxes.map((box) => box.width)).size,
    };
  }

  /**
   * Epic rows whose count text runs past the right edge of their progress
   * column, or into the sibling that follows it (the due chip).
   */
  static async countOverflows(
    panel: Locator,
  ): Promise<{ title: string; overflow: number }[]> {
    return panel.locator('[aria-label^="Epics in"] > li').evaluateAll((items) =>
      items.flatMap((item) => {
        const meter = item.querySelector('.progress');
        const parts = Array.from(
          meter?.querySelectorAll('.count, .plain') ?? [],
        );
        if (meter === null || parts.length === 0) return [];
        const right = Math.max(
          ...parts.map((part) => part.getBoundingClientRect().right),
        );
        const own = meter.getBoundingClientRect();
        const limits = [own.right];
        const next = meter.nextElementSibling?.getBoundingClientRect();
        if (next !== undefined && next.top < own.bottom && next.left > own.left)
          limits.push(next.left);
        return [
          {
            title: item.querySelector('.title')?.textContent.trim() ?? '',
            overflow: right - Math.min(...limits),
          },
        ];
      }),
    );
  }

  /** Measures whether the count text overflows its own rendered label. */
  static async initiativeCount(
    panel: Locator,
    id: string,
  ): Promise<{ text: string; fits: boolean }> {
    return panel
      .locator(`[data-objective="${id}"] .head .progress`)
      .evaluate((meter) => {
        const counts = meter.querySelector('.counts');
        const right = Math.max(
          ...Array.from(
            meter.querySelectorAll('.count'),
            (part) => part.getBoundingClientRect().right,
          ),
        );
        return {
          text: counts?.textContent.replace(/\s+/gu, ' ').trim() ?? '',
          fits: counts !== null && right <= meter.getBoundingClientRect().right,
        };
      });
  }

  /** The left edge of an epic's actions button. */
  static async menuX(
    panel: Locator,
    title: string,
  ): Promise<number | undefined> {
    const box = await panel
      .getByRole('button', { name: `Change ${title}` })
      .boundingBox();
    return box?.x;
  }

  /** The height of the one row matching the text. */
  static async rowHeight(
    rows: Locator,
    title: string,
  ): Promise<number | undefined> {
    return (await rows.filter({ hasText: title }).boundingBox())?.height;
  }
}
