import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import ChatEntry from '#lib/tasks-ui/ChatEntry.svelte';

describe('ChatEntry images', () => {
  it('draws a message that holds the same image twice once per attachment', () => {
    const url = 'https://mc.test/images/same';

    const { body } = render(ChatEntry, {
      props: { role: 'owner', text: 'Twice', imageUrls: [url, url] },
    });

    expect(body.match(/<img /gu)).toHaveLength(2);
    expect(body).toContain('Twice');
  });
});
