/** The viewport a page is drawn in for each width a render asks for. */
export const renderViewports = {
  compact: { width: 420, height: 844 },
  wide: { width: 1280, height: 900 },
} as const;

export type RenderWidth = keyof typeof renderViewports;
