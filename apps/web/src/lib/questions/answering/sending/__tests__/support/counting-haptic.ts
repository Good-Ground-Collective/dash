import type { SendHaptic } from '#lib/questions/answering/sending/send-haptic.ts';

/** A haptic that counts its confirmations. */
export class CountingHaptic implements SendHaptic {
  confirmed = 0;
  confirmSent = (): void => {
    this.confirmed += 1;
  };
}
