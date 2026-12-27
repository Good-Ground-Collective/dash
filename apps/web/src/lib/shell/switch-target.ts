const detailPages = [
  { under: '/objectives', sectionRoot: '/objectives' },
  { under: '/tasks', sectionRoot: '/tasks' },
  { under: '/artifacts', sectionRoot: '/artifacts' },
  { under: '/benches', sectionRoot: '/benches' },
  { under: '/github/pulls', sectionRoot: '/github' },
  { under: '/settings/agents', sectionRoot: '/settings/agents' },
  {
    under: '/settings/integrations/github',
    sectionRoot: '/settings/integrations/github',
  },
  {
    under: '/settings/integrations/jira',
    sectionRoot: '/settings/integrations/jira',
  },
  { under: '/questions', sectionRoot: '/' },
] as const;

/**
 * Where switching workspace lands. A detail page shows one workspace's item, so it gives way to its
 * section's list, or to Home for a question, which has none. Every other page keeps its path and
 * loses its query string, because query parameters can name another workspace's items.
 */
export class SwitchTarget {
  static of(pathname: string): string {
    const detail = detailPages.find(({ under }) =>
      pathname.startsWith(`${under}/`),
    );

    return detail?.sectionRoot ?? pathname;
  }
}
