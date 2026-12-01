import { describe, expect, it } from 'vitest';
import {
  MissionControlRememberedObjectivesFilter,
  type RememberedFilterSaveEvent,
} from '#lib/server/objectives/remembered-objectives-filter.ts';

const filter = new MissionControlRememberedObjectivesFilter({
  apiBaseUrl: 'https://api.example.test',
});

class Post {
  readonly bodies: string[] = [];

  event(search: string): RememberedFilterSaveEvent {
    const form = new FormData();
    form.set('search', search);
    return {
      request: new Request('http://localhost/objectives?/filter', {
        method: 'POST',
        body: form,
      }),
      fetch: async (_input, init) => {
        this.bodies.push(String(init?.body));
        return Response.json(JSON.parse(String(init?.body)));
      },
    };
  }
}

describe('MissionControlRememberedObjectivesFilter.save', () => {
  it('saves the filter the posted query shows, even an emptied one', async () => {
    const post = new Post();

    await filter.save(post.event('?priority=P1,P2'));
    await filter.save(post.event('?priority='));

    expect(post.bodies).toEqual([
      '{"show":[],"priority":["P1","P2"],"due":[],"source":[]}',
      '{"show":[],"priority":[],"due":[],"source":[]}',
    ]);
  });

  it('saves nothing for a query that names no filter', async () => {
    const post = new Post();

    await filter.save(post.event('?other=1'));

    expect(post.bodies).toEqual([]);
  });
});
