/** What a row's pill says, and how it is coloured. */
export interface PillState {
  label: string;
  tone: 'ok' | 'warn' | 'neutral';
}

/** Where a connected account, organization or site stands, as its row's pill says it. */
export interface ConnectionState extends PillState {
  label: 'Connected' | 'Stale' | 'Failing' | 'Expired';
  tone: 'ok' | 'warn';
}

export class ConnectionStates {
  /** The most pressing of what's wrong: an expired token, then a failed read, then an old one. */
  static of(props: {
    expired?: boolean;
    error?: string | null | undefined;
    stale?: boolean | undefined;
  }): ConnectionState {
    if (props.expired === true) return { label: 'Expired', tone: 'warn' };
    if ((props.error ?? null) !== null) {
      return { label: 'Failing', tone: 'warn' };
    }
    if (props.stale === true) return { label: 'Stale', tone: 'warn' };
    return { label: 'Connected', tone: 'ok' };
  }
}
