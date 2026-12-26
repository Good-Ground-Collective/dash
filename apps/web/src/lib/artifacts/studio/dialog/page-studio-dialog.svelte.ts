import { tick } from 'svelte';
import { z } from 'zod';
import type {
  ArtifactSheet,
  SheetOpener,
} from '#lib/artifacts/artifact-sheet.ts';
import type {
  StudioDialog,
  StudioDialogRequest,
} from '#lib/artifacts/studio/dialog/studio-dialog.ts';
import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';

export const pageStudioDialogSveltePropsSchema = z.object({
  cards: z
    .custom<() => readonly OpenQuestion[]>((value) => value instanceof Function)
    .describe('The open questions now, read inside a reactive scope'),
});

export type PageStudioDialogSvelteProps = z.input<
  typeof pageStudioDialogSveltePropsSchema
>;

/** Holds which question a page's dialog is open on, and the element that opened it. */
export class PageStudioDialogSvelte implements StudioDialog {
  private readonly cards: () => readonly OpenQuestion[];
  private asked = $state.raw<StudioDialogRequest | null>(null);
  private opener: SheetOpener | null = null;

  constructor(props: PageStudioDialogSvelteProps) {
    this.cards = pageStudioDialogSveltePropsSchema.parse(props).cards;
  }

  get request(): StudioDialogRequest | null {
    return this.asked;
  }

  open(request: StudioDialogRequest, opener: SheetOpener | null): boolean {
    const card = this.cards().find(
      (candidate) => candidate.ask.questionId === request.questionId,
    );
    const shown = card?.ask.artifacts?.some(
      ({ artifactId, variants }) =>
        artifactId === request.artifactId && variants.length > 0,
    );
    if (card?.ask.mayAnswer !== true || shown !== true) return false;

    this.opener = opener;
    this.asked = request;
    return true;
  }

  async close(): Promise<void> {
    if (this.asked === null) return;
    const opener = this.opener;
    this.asked = null;
    this.opener = null;
    await tick();
    opener?.focus();
  }

  handOver(sheet: ArtifactSheet): void {
    if (this.asked === null) return;
    sheet.open(this.asked, this.opener);
    this.asked = null;
    this.opener = null;
  }
}
