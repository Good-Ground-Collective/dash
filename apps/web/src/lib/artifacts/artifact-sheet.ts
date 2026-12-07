import { createContext } from 'svelte';
import type { ArtifactVariantRef } from '#lib/artifacts/artifact-variant-choices.ts';

/** Which variant of which question's artifact the person asked to see in the sheet. */
export interface ArtifactSheetRequest extends ArtifactVariantRef {
  questionId: string;
}

/** The element focus returns to when the sheet closes. */
export interface SheetOpener {
  focus(): void;
}

/** Opens the live artifact of a question in the slide-out, from any page. */
export interface ArtifactSheet {
  /** The sheet the person asked for, `null` while none is requested. */
  readonly request: ArtifactSheetRequest | null;
  /** Whether something draws the sheet, which is what lets a card offer Open. */
  readonly isRendered: boolean;
  /** Records the request. `opener` is where focus goes back to when the sheet closes. */
  open(request: ArtifactSheetRequest, opener: SheetOpener | null): void;
  /** Ends the request and returns focus to the opener. */
  close(): Promise<void>;
  /** Whatever draws the sheet calls this while it is mounted, and the returned function when it unmounts. */
  registerRenderer(): () => void;
}

/** The shell's one artifact sheet, set by the root layout. */
export const [getArtifactSheet, setArtifactSheet] =
  createContext<ArtifactSheet>();
