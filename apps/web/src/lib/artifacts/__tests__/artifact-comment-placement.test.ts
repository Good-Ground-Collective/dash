import { describe, expect, it } from 'vitest';
import { ArtifactCommentPlacement } from '#lib/artifacts/artifact-comment-placement.ts';

const frame = { left: 100, top: 80, width: 420, height: 600 };
const window = { width: 1440, height: 900 };

describe('ArtifactCommentPlacement', () => {
  it('puts the panel to the right of the element, level with its top, by the frame’s offset', () => {
    const at = ArtifactCommentPlacement.of({
      frame,
      box: { x: 20, y: 50, width: 100, height: 20 },
      window,
    });

    expect(at).toEqual({ left: 100 + 20 + 100 + 12, top: 80 + 50 });
  });

  it('moves to the element’s left when the right has no room', () => {
    const at = ArtifactCommentPlacement.of({
      frame: { left: 1000, top: 80, width: 420, height: 600 },
      box: { x: 200, y: 50, width: 100, height: 20 },
      window,
    });

    expect(at.left).toBe(
      1000 + 200 - 12 - ArtifactCommentPlacement.PANEL_WIDTH,
    );
  });

  it('stays inside the window, in both directions', () => {
    const at = ArtifactCommentPlacement.of({
      frame,
      box: { x: 20, y: 5000, width: 100, height: 20 },
      window,
    });

    expect(at.top).toBe(900 - ArtifactCommentPlacement.PANEL_HEIGHT - 12);
    const narrow = ArtifactCommentPlacement.of({
      frame: { left: 0, top: 0, width: 200, height: 200 },
      box: { x: 0, y: 0, width: 10, height: 10 },
      window: { width: 300, height: 900 },
    });
    expect(narrow.left).toBe(12);
  });
});
