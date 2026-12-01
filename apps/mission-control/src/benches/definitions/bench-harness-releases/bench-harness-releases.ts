import { z } from 'zod';

const harnessPublicationSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('npm'), packageName: z.string().min(1) }),
  z.object({ kind: z.literal('github'), repository: z.string().min(1) }),
]);

/** Where a harness publishes its releases: an npm package, or the GitHub releases of a repository. */
export type HarnessPublication = z.infer<typeof harnessPublicationSchema>;

/**
 * The harnesses Dash can ask a bench to update, by harness id, and where each one's latest release
 * is published. A harness missing here is never offered an update. The bench daemon decides what
 * updating each one runs, so this list and the daemon's allowlist name the same harness ids.
 */
export const benchHarnessReleases = new Map<string, HarnessPublication>([
  ['claude-code', { kind: 'npm', packageName: '@anthropic-ai/claude-code' }],
  ['codex', { kind: 'npm', packageName: '@openai/codex' }],
  ['gemini-cli', { kind: 'npm', packageName: '@google/gemini-cli' }],
  ['opencode', { kind: 'github', repository: 'sst/opencode' }],
  ['copilot-cli', { kind: 'github', repository: 'github/copilot-cli' }],
]);
