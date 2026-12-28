/** Dash's own icons: solid shapes on a 24 by 24 grid, filled with the even-odd rule so inner shapes cut out. */
export const shellIconPaths = {
  home: 'M12 2.5 22 11v10.5h-6.5V16a3.5 3.5 0 0 0-7 0v5.5H2V11z',
  objectives: 'M3 2h3.2v20H3zM8 3h14l-4.5 5.25L22 13.5H8z',
  tasks:
    'M2 3h7.5v7.5H2zM12.5 5H22v3.5h-9.5zM12.5 15.5H22V19h-9.5zM2 17.25a3.75 3.75 0 1 0 7.5 0a3.75 3.75 0 1 0 -7.5 0z',
  agents:
    'M2.5 21.5V12a9.5 9.5 0 0 1 19 0v9.5zM6.7 12.5a1.8 1.8 0 1 0 3.6 0a1.8 1.8 0 1 0 -3.6 0zM13.7 12.5a1.8 1.8 0 1 0 3.6 0a1.8 1.8 0 1 0 -3.6 0z',
  artifacts:
    'M6.5 2H22v15.5h-3V5H6.5zM2 7.5h14.5V22H2zM4.5 19.5H14L9.8 13zM4.6 11.7a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0 -3.2 0z',
  github:
    'M2.1 5.2a3.4 3.4 0 1 0 6.8 0a3.4 3.4 0 1 0 -6.8 0zM2.1 18.8a3.4 3.4 0 1 0 6.8 0a3.4 3.4 0 1 0 -6.8 0zM15.1 18.8a3.4 3.4 0 1 0 6.8 0a3.4 3.4 0 1 0 -6.8 0zM4 9.8h3v4.4H4zM11 3.7h4.5A4.5 4.5 0 0 1 20 8.2v6h-3v-6a1.5 1.5 0 0 0-1.5-1.5H11z',
  benches:
    'M1.5 9h21v4h-21zM4.2 14.5h4L7 22H3zM15.8 14.5h4L21 22h-4zM6.5 2H14v5.5H6.5z',
  sidebar: 'M2 4h20v16H2zM9.5 6.5v11h10v-11z',
  needsYou:
    'M2 3h20v14h-9l-5 5v-5H2zM10.7 5.5h2.6v5.2h-2.6zM10.5 13.3a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0 -3 0z',
  jira: 'M12 1.5 22.5 12 12 22.5 1.5 12zM12 8 8 12l4 4 4-4z',
  chevron: 'M2 10l3-3 7 7 7-7 3 3-10 10z',
  check: 'M2 13l3.5-3.5L10 14l8.5-8.5L22 9 10 21z',
  overview: 'M3 3h8v8H3zM13 3h8v8h-8zM3 13h8v8H3zM13 13h8v8h-8z',
  mission:
    'M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0zM5.5 12a6.5 6.5 0 1 0 13 0a6.5 6.5 0 1 0 -13 0zM9 12a3 3 0 1 0 6 0a3 3 0 1 0 -6 0z',
  work: 'M3 3h5v18H3zM9.5 3h5v12h-5zM16 3h5v15h-5z',
  notes: 'M4 2h11l5 5v15H4zM7.5 10.5h9v2.2h-9zM7.5 15h9v2.2h-9z',
  pause: 'M6 4h4.5v16H6zM13.5 4H18v16h-4.5z',
  resume: 'M7 3.5 20 12 7 20.5z',
  stop: 'M5 5h14v14H5z',
  disclosure: 'M7 3.5 17.5 12 7 20.5z',
  add: 'M10.25 3h3.5v7.25H21v3.5h-7.25V21h-3.5v-7.25H3v-3.5h7.25z',
  close:
    'M5.5 3 12 9.5 18.5 3 21 5.5 14.5 12 21 18.5 18.5 21 12 14.5 5.5 21 3 18.5 9.5 12 3 5.5z',
  comment: 'M2 3h20v15h-10l-6 4.5V18H2z',
  lock: 'M6 10V7.5a6 6 0 0 1 12 0V10h2v12H4V10zm3 0h6V7.5a3 3 0 0 0-6 0z',
  people:
    'M4.5 7a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0 -7 0zM1.5 20v-2.5a6.5 5.5 0 0 1 13 0V20zM13.5 8a3 3 0 1 0 6 0a3 3 0 1 0 -6 0zM16 20v-2.5a7 6 0 0 0-1.6-4.2a5 5 0 0 1 8.1 3.9V20z',
  send: 'M12 2.5 21 11.5h-6v10H9v-10H3z',
  syncNow:
    'M12 3.5a8.5 8.5 0 0 1 6.3 2.8L21 3.6V11h-7.4l2.6-2.6A5.5 5.5 0 0 0 6.9 10H3.8A8.5 8.5 0 0 1 12 3.5zM12 20.5a8.5 8.5 0 0 1-6.3-2.8L3 20.4V13h7.4l-2.6 2.6a5.5 5.5 0 0 0 9.3-1.6h3.1A8.5 8.5 0 0 1 12 20.5z',
  more: 'M2 12a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0zM9.5 12a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0zM17 12a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0z',
  arrow: 'M2 10h11V4l9 8-9 8v-6H2z',
  network:
    'M9 2h6v6h-1.75v3H20v5h2v6h-6v-6h1.5v-2.5h-11V16H8v6H2v-6h2v-5h6.75V8H9z',
} as const;

export type ShellIconName = keyof typeof shellIconPaths;
