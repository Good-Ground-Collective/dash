import type { Locator } from '@playwright/test';

export interface EpicGeometry {
  title: string;
  hasBadges: boolean;
  /** How far the pill row starts to the right of the title's left edge; 0 when they are aligned. */
  badgesOffset: number | undefined;
  rowHeight: number;
  titleX: number;
  ringCentreX: number | undefined;
  menuX: number | undefined;
}

/** The columns of one row's grid, in CSS pixels. */
export interface RowColumns {
  ringColumn: number;
  ringSize: number;
  menuWidth: number;
  menuHeight: number;
  columnGap: number;
  paddingTop: number;
  paddingBottom: number;
}

/**
 * Browser-measured layout of the objectives tree: epic rows (title, pills,
 * height), ring and actions-button positions, and a row's grid columns.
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
        const badgesBox = item
          .querySelector('.badges')
          ?.getBoundingClientRect();
        const ringBox = item
          .querySelector('.ring svg')
          ?.getBoundingClientRect();
        return {
          title: title?.textContent.trim() ?? '',
          hasBadges: badgesBox !== undefined,
          badgesOffset:
            badgesBox === undefined || titleBox === undefined
              ? undefined
              : Math.round(badgesBox.left - titleBox.left),
          rowHeight: Math.round(item.getBoundingClientRect().height),
          titleX: titleBox?.x ?? Number.NaN,
          ringCentreX:
            ringBox === undefined ? undefined : ringBox.x + ringBox.width / 2,
          menuX: item.querySelector('.trigger')?.getBoundingClientRect().x,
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
      .locator('li.epic')
      .filter({ hasText: title })
      .locator('.summary .title')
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

  /** How many rings the epic rows have, and how many distinct centres and sizes they have. */
  static async ringLayout(
    panel: Locator,
  ): Promise<{ count: number; centres: number; sizes: number }> {
    const boxes = await panel
      .locator('[aria-label^="Epics in"] > li .ring svg')
      .evaluateAll((nodes) =>
        nodes.map((node) => {
          const box = node.getBoundingClientRect();
          return { centre: box.x + box.width / 2, size: box.width };
        }),
      );
    return {
      count: boxes.length,
      centres: new Set(boxes.map(({ centre }) => centre)).size,
      sizes: new Set(boxes.map(({ size }) => size)).size,
    };
  }

  /** The grid columns of one row's grid: an initiative's `.head` or an epic's `.summary`. */
  static async columns(grid: Locator): Promise<RowColumns> {
    return grid.evaluate((node) => {
      const ring = node.querySelector('.ring')?.getBoundingClientRect();
      const svg = node.querySelector('.ring svg')?.getBoundingClientRect();
      const menu = node.querySelector('.trigger')?.getBoundingClientRect();
      const style = getComputedStyle(node);
      if (ring === undefined || svg === undefined || menu === undefined) {
        throw new Error('the row has no ring or no actions button');
      }
      return {
        ringColumn: ring.width,
        ringSize: svg.width,
        menuWidth: menu.width,
        menuHeight: menu.height,
        columnGap: menu.left - ring.right,
        paddingTop: Number.parseFloat(style.paddingTop),
        paddingBottom: Number.parseFloat(style.paddingBottom),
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
