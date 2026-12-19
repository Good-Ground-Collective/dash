import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import {
  MissionScopeKey,
  type MissionScopeKeyValue,
} from '@good-ground-collective/agentic-communication-standards';

import type { MissionMemoryCopy } from '#src/services/mission-memory/mission-memory-copy.js';
import type { MissionNote } from '#src/services/mission-memory/mission-note.js';

type Of<Kind extends MissionNote['kind']> = Extract<
  MissionNote,
  { kind: Kind }
>;

const scope = { repository: 'acme/widgets', kind: 'epic', id: '978' } as const;

const agent = {
  kind: 'agent',
  reporterName: 'bench-1',
  harness: 'claude-code',
  sessionId: 'session-b',
  agentId: null,
  agentType: 'code-implementation',
} as const;

/** Notes of the epic `acme/widgets#978` and the copy the bench daemon keeps of them. */
export class MissionNotes {
  static readonly SCOPE = scope;

  static readonly FETCHED_AT = '2026-12-18T10:00:05.000Z';

  static handoff(overrides: Partial<Of<'handoff'>> = {}): Of<'handoff'> {
    return {
      ...MissionNotes.base(),
      kind: 'handoff',
      whereThingsStand: 'Half done.',
      next: 'Finish it.',
      ...overrides,
    };
  }

  static decision(overrides: Partial<Of<'decision'>> = {}): Of<'decision'> {
    return {
      ...MissionNotes.base(),
      kind: 'decision',
      question: 'Which store?',
      choice: 'Files.',
      reason: 'No server.',
      ...overrides,
    };
  }

  static problem(overrides: Partial<Of<'problem'>> = {}): Of<'problem'> {
    return {
      ...MissionNotes.base(),
      kind: 'problem',
      whatBroke: 'The relay stalls.',
      tried: 'Restarting it.',
      fixed: false,
      area: 'relay',
      ...overrides,
    };
  }

  static observation(
    overrides: Partial<Of<'observation'>> = {},
  ): Of<'observation'> {
    return {
      ...MissionNotes.base(),
      kind: 'observation',
      note: 'The relay keeps running.',
      usefulWhen: 'A test hangs.',
      ...overrides,
    };
  }

  static copy(
    notes: readonly MissionNote[],
    options: { fetchedAt?: string; scope?: MissionScopeKeyValue } = {},
  ): MissionMemoryCopy {
    const copyScope = options.scope ?? scope;

    return {
      fetchedAt: options.fetchedAt ?? MissionNotes.FETCHED_AT,
      scope: copyScope,
      etag: '"abc"',
      memory: { scope: copyScope, notes: [...notes] },
    };
  }

  /**
   * Writes the copy of a scope's notes (the epic's by default) in the bench daemon's folder, as
   * it does.
   */
  static async install(props: {
    directory: string;
    notes: readonly MissionNote[];
    scope?: MissionScopeKeyValue;
    fetchedAt?: string;
  }): Promise<void> {
    const key = MissionScopeKey.of(props.scope ?? scope);

    if (key === null) {
      throw new Error('The scope has no key');
    }

    await mkdir(props.directory, { recursive: true });
    await writeFile(
      path.join(props.directory, `${MissionScopeKey.name(key)}.json`),
      JSON.stringify(MissionNotes.copy(props.notes, props)),
    );
  }

  private static base() {
    return {
      noteId: randomUUID(),
      scope,
      ticket: null,
      writtenAt: '2026-12-17T10:00:00.000Z',
      editedAt: null,
      author: agent,
    } as const;
  }
}
