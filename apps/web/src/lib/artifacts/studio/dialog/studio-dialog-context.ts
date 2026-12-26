import { getContext, setContext } from 'svelte';
import type { StudioDialog } from '#lib/artifacts/studio/dialog/studio-dialog.ts';

const dialogKey = Symbol('studio-dialog');

/** The dialog of the page around a component, which only some pages have. */
export class StudioDialogContext {
  static provide(dialog: StudioDialog): void {
    setContext(dialogKey, dialog);
  }

  /** `null` where no page offers the dialog, which leaves Open going to Studio's own page. */
  static find(): StudioDialog | null {
    return getContext<StudioDialog | undefined>(dialogKey) ?? null;
  }
}
