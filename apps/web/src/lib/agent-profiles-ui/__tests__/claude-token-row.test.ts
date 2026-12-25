import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import ClaudeTokenRow from '#lib/agent-profiles-ui/ClaudeTokenRow.svelte';
import type { ListedClaudeToken } from '#lib/api/claude-tokens/claude-token-contracts.ts';

const lentTo = [
  { agentProfileId: '30000000-0000-4000-8000-000000000001', pinned: false },
  { agentProfileId: '30000000-0000-4000-8000-000000000002', pinned: false },
];

/** Server-renders a token's row and returns its markup. */
class Row {
  static draw(loan: Pick<ListedClaudeToken, 'lentTo' | 'agentNames'>): string {
    const alwaysSaves = async () => ({ kind: 'saved' as const });
    return render(ClaudeTokenRow, {
      props: {
        token: {
          id: '40000000-0000-4000-8000-000000000001',
          label: 'Laptop',
          lastFour: 'a1b2',
          broken: false,
          fiveHour: null,
          lastUsedAt: null,
          ...loan,
        },
        busy: false,
        onRename: alwaysSaves,
        onReplace: alwaysSaves,
        onRemove: alwaysSaves,
      },
    }).body;
  }
}

describe('ClaudeTokenRow lent line', () => {
  it('counts the agents when their names couldn’t be read', () => {
    expect(Row.draw({ lentTo, agentNames: null })).toContain(
      'Lent to 2 agents',
    );
  });

  it('says nothing about loans when an unnamed token is lent to nobody', () => {
    expect(Row.draw({ lentTo: [], agentNames: null })).not.toContain('Lent to');
  });

  it('lists the agents by name instead of counting them', () => {
    const body = Row.draw({
      lentTo,
      agentNames: ['Release captain', 'Night reviewer'],
    });

    expect(body).toMatch(/<li[^>]*>Release captain<\/li>/u);
    expect(body).toMatch(/<li[^>]*>Night reviewer<\/li>/u);
    expect(body).not.toContain('Lent to');
  });
});
