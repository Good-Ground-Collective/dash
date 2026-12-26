import type { SubmitFunction } from '$app/forms';
import { invalidate } from '$app/navigation';
import { ObjectivePageDependencies } from '#lib/objectives/detail/objective-page-dependencies.ts';

/** The `update` SvelteKit hands an enhanced form's callback. */
type FormUpdate = Parameters<
  Exclude<Awaited<ReturnType<SubmitFunction>>, void>
>[0]['update'];

/** Reading the objective page's data again, without the mission chat's transcript. */
export class ObjectivePageRefresh {
  /** Reads the objective again, and not the transcript. */
  static reload(): Promise<void> {
    return invalidate(ObjectivePageDependencies.DETAIL);
  }

  /**
   * Applies a form's outcome to the page, then reads the objective again and not the transcript.
   * `reset` is as for SvelteKit's `update`.
   */
  static async updateThenReload(
    update: FormUpdate,
    options: { reset?: boolean } = {},
  ): Promise<void> {
    await update({ ...options, refreshAll: false });
    await ObjectivePageRefresh.reload();
  }

  /** For a form on the objective page with nothing of its own to do after its outcome applies. */
  static readonly submitted: SubmitFunction =
    () =>
    ({ update }) =>
      ObjectivePageRefresh.updateThenReload(update);
}
