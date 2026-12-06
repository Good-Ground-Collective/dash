import type { HttpModule } from '#src/platform/contracts/http-module.ts';

const skipOverride = Symbol.for('skip-override');

/**
 * Stands in for a browser in route tests: a browser always sends `Origin` with a write, so tests
 * that call a guarded route as the web app would list `BrowserOrigin.stamping(origin)` ahead of the
 * modules and allow `origin` in the server's `corsOrigins`. A request that already names an origin
 * keeps it, and the exact-origin checks themselves are tested in `browser-write-guard.test.ts`.
 */
export class BrowserOrigin {
  /** Dash's production web origin, for tests that have no origin of their own. */
  static readonly DASH_ORIGIN = 'https://dash.doublel.studio';

  static stamping(origin: string): HttpModule {
    const plugin: HttpModule['plugin'] = async (app) => {
      app.addHook('onRequest', async (request) => {
        request.headers.origin ??= origin;
      });
    };
    // SAFETY: Fastify keys an unencapsulated plugin on this symbol, which is how the hook reaches the modules' scopes.
    Object.assign(plugin, { [skipOverride]: true });
    return { plugin };
  }
}
