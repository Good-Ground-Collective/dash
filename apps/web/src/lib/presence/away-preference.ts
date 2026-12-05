import { createContext } from 'svelte';

/** Whether the signed-in person has turned on I’m away. Read `away` and `failure` inside a reactive scope. */
export interface AwayPreference {
  readonly away: boolean;
  /** What to tell the person when their last switch did not go through, or null. */
  readonly failure: string | null;
  /** Shows the choice at once, stores it in Mission Control, and puts it back with a `failure` when that fails. */
  choose(away: boolean): Promise<void>;
}

/** The tab's I’m away preference, set by the root layout. */
export const [getAwayPreference, setAwayPreference] =
  createContext<AwayPreference>();
