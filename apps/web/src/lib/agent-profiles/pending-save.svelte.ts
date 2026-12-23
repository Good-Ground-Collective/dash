import type { SubmitFunction } from '$app/forms';

/** The one save a group of forms may have under way, so a second change can't be worked out from what the first is still replacing. */
export class PendingSaveSvelte {
  busy = $state(false);

  /** For `use:enhance`. It drops a submit made while another is pending, and keeps what was typed. */
  readonly submit: SubmitFunction = ({ cancel }) => {
    if (this.busy) {
      cancel();
      return;
    }
    this.busy = true;
    return async ({ update }) => {
      try {
        await update({ reset: false });
      } finally {
        this.busy = false;
      }
    };
  };
}
