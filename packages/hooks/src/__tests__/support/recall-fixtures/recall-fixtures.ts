import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { MissionScopeKey } from '@good-ground-collective/agentic-communication-standards';

import type { ToolServerScratch } from '#src/__tests__/support/tool-server-scratch/tool-server-scratch.js';
import { RememberFixtures } from '#src/__tests__/support/remember-fixtures/remember-fixtures.js';
import {
  type ToolArguments,
  toolArgumentsSchema,
} from '#src/services/tool-server/tool-input/tool-arguments.js';

const scope = {
  repository: 'acme/tracker',
  kind: 'epic',
  id: '979',
} as const;

const base = {
  scope: scope,
  ticket: '1026',
  writtenAt: '2026-12-05T10:00:00.000Z',
  editedAt: null,
  author: {
    kind: 'agent',
    reporterName: 'bench-1',
    harness: 'claude-code',
    sessionId: 'session-b',
    agentId: null,
    agentType: 'builder',
  },
} as const;

/** Calls of `recall` and the copies of a mission's notes the bench daemon would have written. */
export class RecallFixtures {
  static readonly SCOPE = scope;

  static readonly OBSERVATION = {
    ...base,
    noteId: '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e',
    kind: 'observation',
    note: 'The relay keeps running.',
    usefulWhen: 'A test hangs.',
  } as const;

  static readonly HANDOFF = {
    ...base,
    noteId: '4a3c9d2f-5e6b-4c7d-9e8f-0a1b2c3d4e5f',
    kind: 'handoff',
    whereThingsStand: 'Half done.',
    next: 'Finish it.',
  } as const;

  /** The call as the tool server hands it to `recall`, with what the hook adds. */
  static args(kind?: 'handoff' | 'observation'): ToolArguments {
    return toolArgumentsSchema.parse(
      kind === undefined
        ? RememberFixtures.HOOKED
        : { ...RememberFixtures.HOOKED, kind },
    );
  }

  /** Writes the copy of the scope's notes, fetched 12 seconds ago, as the bench daemon does. */
  static async install(
    scratch: ToolServerScratch,
    notes: readonly (
      typeof RecallFixtures.OBSERVATION | typeof RecallFixtures.HANDOFF
    )[],
  ): Promise<void> {
    const key = MissionScopeKey.of(RecallFixtures.SCOPE);

    if (key === null) {
      throw new Error('The scope has no key');
    }

    const directory = scratch.state.config.missionMemoryDirectory;

    await mkdir(directory, { recursive: true });
    await writeFile(
      path.join(directory, `${MissionScopeKey.name(key)}.json`),
      JSON.stringify({
        fetchedAt: new Date(Date.now() - 12_000).toISOString(),
        scope: RecallFixtures.SCOPE,
        etag: '"abc"',
        memory: { scope: RecallFixtures.SCOPE, notes },
      }),
    );
  }
}
