/** What Mission Control accepts in a render result, so the renderer never posts one it would turn away. */
export const renderLimits = {
  maxOverflowPixels: 100_000,
  maxPngBytes: 4 * 1024 * 1024,
} as const;
