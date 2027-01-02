import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import RepositorySelect from '#lib/repository-picker-ui/select/RepositorySelect.svelte';

class Drawn {
  static of(props: {
    repositories: string[] | null;
    suggested?: string[];
    workspaceId?: string | null;
    describedBy?: string;
  }): string {
    return render(RepositorySelect, {
      props: { id: 'repository', workspaceId: 'workspace-1', ...props },
    }).body;
  }

  static optionsOf(html: string): string[] {
    return [...html.matchAll(/<option[^>]*>([^<]*)<\/option>/gu)].map(
      ([, text]) => text?.trim() ?? '',
    );
  }
}

describe('RepositorySelect', () => {
  it('offers the suggested repositories first', () => {
    const html = Drawn.of({
      repositories: ['orchard/app', 'orchard/sync'],
      suggested: ['orchard/sync'],
    });

    expect(Drawn.optionsOf(html)).toEqual([
      'Choose a repository',
      'orchard/sync',
      'orchard/app',
    ]);
    expect(html).not.toContain('disabled');
  });

  it('offers the repositories with no workspace to remember a choice in', () => {
    const html = Drawn.of({
      workspaceId: null,
      repositories: ['orchard/app'],
    });

    expect(Drawn.optionsOf(html)).toEqual([
      'Choose a repository',
      'orchard/app',
    ]);
    expect(html).not.toContain('disabled');
  });

  it('posts the choice as the repository', () => {
    const html = Drawn.of({ repositories: [] });

    expect(html).toMatch(/<select[^>]* name="repository"/u);
  });

  it('is described by the text it is given', () => {
    const html = Drawn.of({ repositories: [], describedBy: 'detail' });

    expect(html).toMatch(/<select[^>]* aria-describedby="detail"/u);
  });

  it.each([
    { title: 'an empty list', repositories: [], option: 'No repositories' },
    {
      title: 'a list that could not be read',
      repositories: null,
      option: 'Repositories didn’t load',
    },
  ])('is disabled and says so for $title', ({ repositories, option }) => {
    const html = Drawn.of({ repositories });

    expect(html).toMatch(/<select[^>]* disabled/u);
    expect(Drawn.optionsOf(html)).toEqual([option]);
  });
});
