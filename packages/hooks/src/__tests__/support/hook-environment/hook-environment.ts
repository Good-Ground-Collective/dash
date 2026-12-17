import path from 'node:path';

import { vi } from 'vitest';

/** Points the environment variables a hook reads for its folders and its relay into a scratch state, so a test never meets the shell's. */
export class HookEnvironment {
  /** The caller restores the environment with `vi.unstubAllEnvs`. XDG_CONFIG_HOME is the folder itself, where `dash/hooks.json` is written. The project folder and the relay's address, key and reporter name are unset. */
  static isolate(stateDirectory: string): void {
    vi.stubEnv('XDG_STATE_HOME', path.join(stateDirectory, 'xdg'));
    vi.stubEnv('XDG_CONFIG_HOME', stateDirectory);
    vi.stubEnv('CLAUDE_PROJECT_DIR', undefined);
    vi.stubEnv('DASH_API_URL', undefined);
    vi.stubEnv('DASH_API_KEY', undefined);
    vi.stubEnv('DASH_REPORTER_NAME', undefined);
  }
}
