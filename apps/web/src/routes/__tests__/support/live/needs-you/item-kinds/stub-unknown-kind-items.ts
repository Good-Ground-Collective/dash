/** An item of a kind a newer Mission Control sends, which this build was not written for. */
export interface StubUnknownKindNeedsYouItem {
  id: string;
  kind: 'future_kind';
  openedAt: string;
  resolvedAt: string | null;
}

/** The item of an unknown kind the Needs you stub can hold. */
export class StubUnknownKindItems {
  static readonly NAMES = ['future-kind'] as const;

  static isName(name: string): name is (typeof this.NAMES)[number] {
    return StubUnknownKindItems.NAMES.some((known) => known === name);
  }

  static named(props: { minutesAgo: number }): StubUnknownKindNeedsYouItem {
    return {
      id: 'b0000000-0000-4000-8000-000000000016',
      kind: 'future_kind',
      openedAt: new Date(Date.now() - props.minutesAgo * 60_000).toISOString(),
      resolvedAt: null,
    };
  }
}
