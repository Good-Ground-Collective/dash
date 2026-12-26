import type {
  ArtifactSheet,
  SheetOpener,
} from '#lib/artifacts/artifact-sheet.ts';
import type { ArtifactVariantRef } from '#lib/artifacts/artifact-variant-choices.ts';

/** Which variant of which question's artifact the dialog over the page shows. */
export interface StudioDialogRequest extends ArtifactVariantRef {
  questionId: string;
}

/** Studio in a dialog over the page that hosts it, one question at a time. */
export interface StudioDialog {
  /** `null` while the dialog is closed. */
  readonly request: StudioDialogRequest | null;
  /**
   * Opens the dialog, keeping `opener` to give focus back to. Returns `false`, and opens nothing,
   * when the question is not open to this person or does not show that artifact.
   */
  open(request: StudioDialogRequest, opener: SheetOpener | null): boolean;
  /** Closes the dialog and returns focus to the opener. */
  close(): Promise<void>;
  /** Moves what the dialog shows into the sheet, as a screen narrowed to a phone's needs. */
  handOver(sheet: ArtifactSheet): void;
}
