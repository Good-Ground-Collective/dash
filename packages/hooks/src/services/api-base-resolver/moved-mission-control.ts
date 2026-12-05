/** Mission Control's production address before and after it moved under the web app's host. */
export class MovedMissionControl {
  static readonly LEGACY_ORIGIN = 'https://api.dash.doublel.studio';
  static readonly CURRENT_BASE = 'https://dash.doublel.studio/mc';
  static readonly PROBE_URL = `${MovedMissionControl.CURRENT_BASE}/healthz`;

  /** Whether `apiUrl` is exactly the old origin, with or without a trailing slash. */
  static isLegacy(apiUrl: string): boolean {
    if (!URL.canParse(apiUrl)) {
      return false;
    }

    const url = new URL(apiUrl);
    return (
      url.origin === MovedMissionControl.LEGACY_ORIGIN &&
      url.pathname === '/' &&
      url.search === '' &&
      url.hash === ''
    );
  }
}
