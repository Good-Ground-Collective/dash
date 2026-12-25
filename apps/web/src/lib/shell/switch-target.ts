const detailPages = [
  { under: '/objectives', sectionRoot: '/objectives' },
  { under: '/tasks', sectionRoot: '/tasks' },
  { under: '/artifacts', sectionRoot: '/artifacts' },
  { under: '/benches', sectionRoot: '/benches' },
  { under: '/github/pulls', sectionRoot: '/github' },
  { under: '/settings/agents', sectionRoot: '/settings/agents' },
  { under: '/questions', sectionRoot: '/' },
] as const;

/**
 * Where switching workspace lands. A detail page shows one workspace's item, so it gives way to its
 * section's list, or to Home for a question, which has none. Every other page is the same address in
 * any workspace.
 */
export class SwitchTarget {
  static of(pathname: string): string {
    const detail = detailPages.find(({ under }) =>
      pathname.startsWith(`${under}/`),
    );

    return detail?.sectionRoot ?? pathname;
  }
}
