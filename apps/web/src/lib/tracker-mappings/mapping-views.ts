const views = [
  { view: 'statuses', label: 'Statuses' },
  { view: 'priority', label: 'Priority' },
  { view: 'due-date', label: 'Due date' },
] as const;

export type MappingViewName = (typeof views)[number]['view'];

/** The tabs of a mapping page, as its `?tab=` names them. */
export class MappingViews {
  static readonly ALL = views;

  /** The statuses for an address naming no tab the page has. */
  static of(tab: string | null): MappingViewName {
    return views.find(({ view }) => view === tab)?.view ?? 'statuses';
  }
}
