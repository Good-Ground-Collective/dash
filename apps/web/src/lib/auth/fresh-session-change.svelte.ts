import { MissionControlError } from '#lib/api/mission-control-error.ts';
import type { PasskeyAuth } from '#lib/auth/passkey-auth.ts';
import { passkeyWording } from '#lib/auth/passkey-wording.ts';

type Action = () => Promise<void>;

/** Changes that need a recent sign-in, and what the page shows while one runs. */
export class FreshSessionChangeSvelte {
  private readonly auth: Pick<PasskeyAuth, 'signIn'>;
  private readonly explain: (cause: unknown) => string;
  private readonly onChanged: Action;
  private readonly onDeviceNotFound: Action;
  private working = $state(false);
  private message = $state<string | null>(null);
  private parked = $state<Action | null>(null);

  constructor(props: {
    auth: Pick<PasskeyAuth, 'signIn'>;
    /** A sentence for the person, from a failure. */
    explain: (cause: unknown) => string;
    /** Runs after a change succeeds, to refresh what the page shows. */
    onChanged?: Action;
    /** Runs when Mission Control says the device is already gone, to refresh what the page shows. */
    onDeviceNotFound?: Action;
  }) {
    this.auth = props.auth;
    this.explain = props.explain;
    this.onChanged = props.onChanged ?? (async () => undefined);
    this.onDeviceNotFound = props.onDeviceNotFound ?? (async () => undefined);
  }

  /** True while a change runs. */
  get busy(): boolean {
    return this.working;
  }

  /** What went wrong with the last change, or `null`. */
  get error(): string | null {
    return this.message;
  }

  /** The change waiting on a fresh sign-in, or `null`. */
  get pending(): Action | null {
    return this.parked;
  }

  /** Runs a change. A stale session parks it for `confirmAndRetry`. */
  async run(action: Action): Promise<void> {
    await this.attempt({ action, parkAs: action });
  }

  /** Signs in with a passkey, then retries the parked change. If the session is still stale, the same change stays parked. */
  async confirmAndRetry(): Promise<void> {
    const retry = this.parked;
    if (retry === null) return;

    await this.attempt({
      action: async () => {
        await this.auth.signIn({ autofill: false });
        await retry();
      },
      parkAs: retry,
    });
  }

  private async attempt(props: {
    action: Action;
    parkAs: Action;
  }): Promise<void> {
    this.working = true;
    this.message = null;
    try {
      await props.action();
      this.parked = null;
      await this.onChanged();
    } catch (cause) {
      await this.classify({ cause, parkAs: props.parkAs });
    } finally {
      this.working = false;
    }
  }

  private async classify(props: {
    cause: unknown;
    parkAs: Action;
  }): Promise<void> {
    const { cause } = props;
    if (
      cause instanceof MissionControlError &&
      cause.code === 'SESSION_NOT_FRESH'
    ) {
      this.parked = props.parkAs;
      return;
    }

    this.parked = null;
    if (passkeyWording.isCancellation(cause)) return;

    this.message = this.explain(cause);
    if (
      cause instanceof MissionControlError &&
      cause.code === 'DEVICE_NOT_FOUND'
    ) {
      await this.onDeviceNotFound();
    }
  }
}
