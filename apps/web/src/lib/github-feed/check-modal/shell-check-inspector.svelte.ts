import { tick } from 'svelte';
import type {
  CheckInspector,
  CiPanelSource,
} from '#lib/github-feed/check-modal/check-inspector.ts';
import type { CiPanel, FailingCheckSet } from '#lib/github-feed/ci-types.ts';

/** Holds what the shell shows over any page: the check modal and the slide-out behind it. */
export class ShellCheckInspectorSvelte implements CheckInspector {
  private openSet = $state<FailingCheckSet | null>(null);
  private panelId = $state<string | null>(null);
  private source = $state<CiPanelSource | null>(null);
  private checksOpener: HTMLElement | null = null;
  private panelOpener: HTMLElement | null = null;

  get checks(): FailingCheckSet | null {
    return this.openSet;
  }

  get panel(): CiPanel | null {
    if (this.panelId === null || this.source === null) return null;
    return this.source(this.panelId);
  }

  openChecks(set: FailingCheckSet, trigger: HTMLElement): void {
    if (set.checks.length === 0) return;
    this.checksOpener = trigger;
    this.openSet = set;
  }

  openPanel(id: string, trigger: HTMLElement): void {
    if (this.panelId === null) this.panelOpener = trigger;
    this.panelId = id;
  }

  setPanelSource(source: CiPanelSource | null): void {
    this.source = source;
    if (source === null) this.panelId = null;
  }

  async closeChecks(): Promise<void> {
    const opener = this.checksOpener;
    this.openSet = null;
    this.checksOpener = null;
    await tick();
    opener?.focus();
  }

  async closePanel(): Promise<void> {
    const opener = this.panelOpener;
    this.panelId = null;
    this.panelOpener = null;
    await tick();
    opener?.focus();
  }

  /** Closes whatever is open without moving focus, for when the page underneath has gone. */
  closeAll(): void {
    this.openSet = null;
    this.checksOpener = null;
    this.panelId = null;
    this.panelOpener = null;
  }

  /** Swaps the modal for the repository's slide-out; closing that returns focus to what opened the modal. */
  showRepositoryChecks(): void {
    const panel = this.openSet?.repoPanel ?? null;
    const opener = this.checksOpener;
    this.openSet = null;
    this.checksOpener = null;
    if (panel !== null && opener !== null) this.openPanel(panel, opener);
  }
}
