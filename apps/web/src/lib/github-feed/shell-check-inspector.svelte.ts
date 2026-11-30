import { tick } from 'svelte';
import type {
  CheckInspector,
  CiPanelSource,
} from '#lib/github-feed/check-inspector.ts';
import type { CiPanel, FailingCheckSet } from '#lib/github-feed/ci-types.ts';

/** Holds what the shell shows over any page: the check modal and the slide-out behind it. */
export class ShellCheckInspectorSvelte implements CheckInspector {
  checks = $state<FailingCheckSet | null>(null);
  private panelId = $state<string | null>(null);
  private source = $state<CiPanelSource | null>(null);
  private checksOpener: HTMLElement | null = null;
  private panelOpener: HTMLElement | null = null;

  get panel(): CiPanel | null {
    if (this.panelId === null || this.source === null) return null;
    return this.source(this.panelId);
  }

  openChecks(set: FailingCheckSet, trigger: HTMLElement): void {
    this.checksOpener = trigger;
    this.checks = set;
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
    this.checks = null;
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

  /** Swaps the modal for the repository's slide-out; closing that returns focus to what opened the modal. */
  showRepositoryChecks(): void {
    const panel = this.checks?.repoPanel ?? null;
    const opener = this.checksOpener;
    this.checks = null;
    this.checksOpener = null;
    if (panel !== null && opener !== null) this.openPanel(panel, opener);
  }
}
