import { createContext } from 'svelte';

/** Whether the signed-in person reads one-line session summaries where a session is described. Read `enabled` inside a reactive scope. */
export interface SummaryPreference {
  readonly enabled: boolean;
  /** Sets it as the person just chose, or as Mission Control last said. */
  set(enabled: boolean): void;
}

/** The tab's summary preference, set by the root layout. */
export const [getSummaryPreference, setSummaryPreference] =
  createContext<SummaryPreference>();
