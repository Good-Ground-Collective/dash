import type { SendHaptic } from '#lib/questions/answering/sending/send-haptic.ts';

const tickMilliseconds = 15;

/**
 * Vibrates through the Vibration API where the browser has one. Elsewhere it falls back to the iOS 17.4+ switch-control
 * haptic: clicking a hidden label around `<input type="checkbox" switch>`. WebKit may require transient user activation
 * for that, so after an awaited network call it can silently do nothing. Every failure, including a missing `navigator`
 * or `document`, is swallowed: a haptic must never disturb the send flow.
 */
export class BrowserSendHaptic implements SendHaptic {
  confirmSent(): void {
    try {
      if ('vibrate' in navigator) {
        navigator.vibrate(tickMilliseconds);
        return;
      }
      this.clickSwitch();
    } catch {
      return;
    }
  }

  private clickSwitch(): void {
    const label = document.createElement('label');
    try {
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.setAttribute('switch', '');
      label.setAttribute('aria-hidden', 'true');
      label.style.cssText =
        'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none;';
      label.appendChild(input);
      document.body.appendChild(label);
      label.click();
    } finally {
      label.remove();
    }
  }
}
