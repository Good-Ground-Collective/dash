import { tick } from 'svelte';
import type {
  ArtifactSheet,
  ArtifactSheetRequest,
  SheetOpener,
} from '#lib/artifacts/artifact-sheet.ts';

/** Holds the sheet request the shell shows over any page, and the element that opened it. */
export class ShellArtifactSheetSvelte implements ArtifactSheet {
  private asked = $state<ArtifactSheetRequest | null>(null);
  private renderers = $state(0);
  private opener: SheetOpener | null = null;

  get request(): ArtifactSheetRequest | null {
    return this.asked;
  }

  get isRendered(): boolean {
    return this.renderers > 0;
  }

  open(request: ArtifactSheetRequest, opener: SheetOpener | null): void {
    if (this.asked === null) this.opener = opener;
    this.asked = request;
  }

  async close(): Promise<void> {
    const opener = this.opener;
    this.asked = null;
    this.opener = null;
    await tick();
    opener?.focus();
  }

  registerRenderer(): () => void {
    this.renderers += 1;
    return () => {
      this.renderers -= 1;
    };
  }
}
