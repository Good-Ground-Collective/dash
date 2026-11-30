import { createContext } from 'svelte';
import type { CiPanel, FailingCheckSet } from '#lib/github-feed/ci-types.ts';

/** Finds the slide-out an id names, or `null` when nothing in the feed matches it. */
export type CiPanelSource = (id: string) => CiPanel | null;

/** Opens a failing check, or a slide-out of checks, from any page; focus returns to `trigger` when it closes. */
export interface CheckInspector {
  openChecks(set: FailingCheckSet, trigger: HTMLElement): void;
  openPanel(id: string, trigger: HTMLElement): void;
  /** Pages that can build slide-outs register here and clear it on leaving. */
  setPanelSource(source: CiPanelSource | null): void;
}

/** The shell's one check inspector, set by the root layout. */
export const [getCheckInspector, setCheckInspector] =
  createContext<CheckInspector>();
