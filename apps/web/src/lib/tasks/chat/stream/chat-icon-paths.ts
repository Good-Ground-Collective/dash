/**
 * The chat's own solid icons: shapes on a 24 by 24 grid, filled with the even-odd rule so inner
 * shapes cut out.
 */
export const chatIconPaths = {
  add: 'M10.25 3h3.5v7.25H21v3.5h-7.25V21h-3.5v-7.25H3v-3.5h7.25z',
  send: 'M12 2.5 21 11.5h-6v10H9v-10H3z',
  disclosure: 'M7 3.5 17.5 12 7 20.5z',
} as const;

export type ChatIconName = keyof typeof chatIconPaths;
