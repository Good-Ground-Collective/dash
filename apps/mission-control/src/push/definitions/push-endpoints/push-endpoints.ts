const exactHosts = ['fcm.googleapis.com', 'web.push.apple.com'];

const suffixHosts = [
  '.push.services.mozilla.com',
  '.notify.windows.com',
  '.push.apple.com',
];

/** Which push services this Dash will post to. The server sends to the address a browser registers, so only the hosts of real push services are accepted. */
export class PushEndpoints {
  /** True for an https address whose parsed host is a push service's, either exactly or as a subdomain of one. */
  static isAllowed(value: string): boolean {
    if (!URL.canParse(value)) {
      return false;
    }
    const { protocol, hostname } = new URL(value);
    return (
      protocol === 'https:' &&
      (exactHosts.includes(hostname) ||
        suffixHosts.some((suffix) => hostname.endsWith(suffix)))
    );
  }
}
