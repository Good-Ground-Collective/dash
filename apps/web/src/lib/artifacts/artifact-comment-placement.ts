/** A rectangle in the page's own pixels. */
export interface PagePixels {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** A corner of the composer panel on the page. */
export interface PanelCorner {
  left: number;
  top: number;
}

/** Where the composer sits beside a picked element. */
export class ArtifactCommentPlacement {
  /** The width of the composer panel in pixels. */
  static readonly PANEL_WIDTH = 320;

  /** The tallest the composer panel is expected to be, which is what is left clear below it. */
  static readonly PANEL_HEIGHT = 300;

  private static readonly GAP = 12;
  private static readonly MARGIN = 12;

  /** The top left corner of the composer panel, from the picked element's `box` in the frame's document and where the frame is on the page. It sits to the right of the element, or to its left when there is no room, and level with the element's top. The frame's own scroll is not known, so an element picked far down a long document is placed at the frame's edge instead of off the screen. */
  static of(props: {
    frame: PagePixels;
    box: { x: number; y: number; width: number; height: number };
    window: { width: number; height: number };
  }): PanelCorner {
    const { frame, box } = props;
    const elementLeft =
      frame.left + ArtifactCommentPlacement.clamp(box.x, 0, frame.width);
    const elementTop =
      frame.top + ArtifactCommentPlacement.clamp(box.y, 0, frame.height);
    const elementWidth = Math.min(
      box.width,
      frame.left + frame.width - elementLeft,
    );
    const panelWidth = ArtifactCommentPlacement.PANEL_WIDTH;
    const panelHeight = ArtifactCommentPlacement.PANEL_HEIGHT;
    const gap = ArtifactCommentPlacement.GAP;
    const margin = ArtifactCommentPlacement.MARGIN;
    const right = elementLeft + elementWidth + gap;
    const left = elementLeft - gap - panelWidth;
    const fits = right + panelWidth <= props.window.width - margin;
    return {
      left: ArtifactCommentPlacement.clamp(
        fits ? right : left,
        margin,
        props.window.width - panelWidth - margin,
      ),
      top: ArtifactCommentPlacement.clamp(
        elementTop,
        margin,
        props.window.height - panelHeight - margin,
      ),
    };
  }

  private static clamp(value: number, low: number, high: number): number {
    return Math.min(Math.max(value, low), Math.max(low, high));
  }
}
