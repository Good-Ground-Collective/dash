import { createContext } from 'svelte';
import type { NeedsYouSelection } from '#lib/needs-you/selection/needs-you-selection.ts';

/** The tab's current Needs you selection. Read `current` inside a reactive scope. */
export interface NeedsYouSelectionSource {
  readonly current: NeedsYouSelection;
}

/** Set by the root layout, so every page and the bubble read the same selection. */
export const [getNeedsYouSelection, setNeedsYouSelection] =
  createContext<NeedsYouSelectionSource>();
