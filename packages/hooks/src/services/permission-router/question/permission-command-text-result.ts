/** What the card shows of the tool input, or that it can't be shown whole. */
export type PermissionCommandTextResult =
  { fits: true; text: string } | { fits: false };
