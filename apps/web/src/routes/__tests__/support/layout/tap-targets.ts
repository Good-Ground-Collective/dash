import { expect, type Locator } from '@playwright/test';

/** The phone width the v1 regression pass looked at. */
export const phone = { width: 390, height: 844 } as const;

/** The desktop viewport the visual captures and layout checks use. */
export const desktop = { width: 1280, height: 720 } as const;

/** The smallest height a control can have and still be a comfortable tap. */
const minimumTapHeight = 44;

/** Checks how big a control is to hit. */
export class TapTargets {
  /** The control's box is at least 44 px tall. */
  static async expectTallEnough(control: Locator): Promise<void> {
    const box = await control.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(minimumTapHeight);
  }

  /** A 44 px tall strip centred on the control still lands on it, whatever the control's own box says. */
  static async expectHitAreaTallEnough(control: Locator): Promise<void> {
    await control.evaluate((element) => {
      element.scrollIntoView({ block: 'center' });
    });
    const box = await control.boundingBox();
    if (box === null) throw new Error('The control has no box to hit.');
    const x = box.x + box.width / 2;
    const centre = box.y + box.height / 2;
    for (const y of [centre - 21, centre + 21]) {
      const hit = await control.evaluate(
        (element, point) =>
          element.contains(document.elementFromPoint(point.x, point.y)),
        { x, y },
      );
      expect(hit, `the point ${y - centre} px from the centre`).toBe(true);
    }
  }

  /** No point inside the neighbour's box, its edges included, lands on the control or any other control: across its middle it lands on the neighbour, and at its edges on the neighbour or on plain page. */
  static async expectLeavesNeighbourClickable(
    control: Locator,
    neighbour: Locator,
  ): Promise<void> {
    await control.evaluate((element) => {
      element.scrollIntoView({ block: 'center' });
    });
    const box = await neighbour.boundingBox();
    if (box === null) throw new Error('The neighbour has no box to hit.');
    const inset = 1;
    const xs = [
      box.x + inset,
      box.x + box.width / 2,
      box.x + box.width - inset,
    ];
    const ys = [
      box.y + inset,
      box.y + box.height / 2,
      box.y + box.height - inset,
    ];
    for (const x of xs) {
      for (const y of ys) {
        const landed = await neighbour.evaluate(
          (element, point) => {
            const hit = document.elementFromPoint(point.x, point.y);
            if (hit !== null && element.contains(hit)) return null;
            const control = hit?.closest('a, button, input, select, textarea');
            if (!point.centre && (hit ?? null) !== null && !control) {
              return null;
            }
            return (control ?? hit)?.outerHTML.slice(0, 120) ?? 'nothing';
          },
          { x, y, centre: y === ys[1] },
        );
        expect(
          landed,
          `the point ${Math.round(x - box.x)}, ${Math.round(y - box.y)} px into the neighbour`,
        ).toBeNull();
      }
    }
  }

  /** The control sits clear of a fixed floating element: their horizontal ranges don't overlap, and with the control scrolled to the floating element's height, its corners still land on it. */
  static async expectClearOfFloating(
    control: Locator,
    floating: Locator,
  ): Promise<void> {
    const floatingBox = await floating.boundingBox();
    if (floatingBox === null)
      throw new Error('The floating element has no box.');

    const floatingCentre = floatingBox.y + floatingBox.height / 2;
    await control.evaluate((element, target) => {
      const top = element.getBoundingClientRect().top + window.scrollY;
      const height = element.getBoundingClientRect().height;
      window.scrollTo(0, top + height / 2 - target);
    }, floatingCentre);

    const box = await control.boundingBox();
    if (box === null) throw new Error('The control has no box.');

    const controlIsRightOfFloating = box.x >= floatingBox.x + floatingBox.width;
    const controlIsLeftOfFloating = box.x + box.width <= floatingBox.x;

    expect(
      controlIsRightOfFloating || controlIsLeftOfFloating,
      `the control spans x ${Math.round(box.x)} to ${Math.round(box.x + box.width)} and the floating element x ${Math.round(floatingBox.x)} to ${Math.round(floatingBox.x + floatingBox.width)}`,
    ).toBe(true);

    const inset = 3;
    const corners = [
      { x: box.x + inset, y: box.y + inset },
      { x: box.x + box.width - inset, y: box.y + inset },
      { x: box.x + inset, y: box.y + box.height - inset },
      { x: box.x + box.width - inset, y: box.y + box.height - inset },
    ];

    for (const corner of corners) {
      const hit = await control.evaluate(
        (element, point) =>
          element.contains(document.elementFromPoint(point.x, point.y)),
        corner,
      );
      expect(
        hit,
        `the corner at ${Math.round(corner.x)}, ${Math.round(corner.y)}`,
      ).toBe(true);
    }
  }
}
