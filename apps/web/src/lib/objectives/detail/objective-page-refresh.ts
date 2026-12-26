import type { SubmitFunction } from '$app/forms';
import { invalidate } from '$app/navigation';
import { ObjectivePageDependencies } from '#lib/objectives/detail/objective-page-dependencies.ts';

/** The part of an enhanced form's `update` the objective page calls. */
type FormUpdate = (options: {
  reset?: boolean;
  refreshAll: boolean;
}) => Promise<void>;

/** Reading the objective page's data again, without the mission chat's transcript. */
export class ObjectivePageRefresh {
  /** Reads the objective again, and not the transcript. */
  static reload(): Promise<void> {
    return invalidate(ObjectivePageDependencies.DETAIL);
  }

  /**
   * Shows a form's outcome, then reads the objective again and not the transcript. `reset` is as
   * for SvelteKit's `update`.
   */
  static async show(
    update: FormUpdate,
    options: { reset?: boolean } = {},
  ): Promise<void> {
    await update({ ...options, refreshAll: false });
    await ObjectivePageRefresh.reload();
  }

  /** For a form on the objective page with nothing of its own to do after its outcome shows. */
  static readonly submitted: SubmitFunction =
    () =>
    ({ update }) =>
      ObjectivePageRefresh.show(update);
}
