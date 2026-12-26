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

describe('ChatEntry authors', () => {
  it('names another person above their line', () => {
    const { body } = render(ChatEntry, {
      props: { role: 'owner', text: 'Hi', author: 'Grace Hopper' },
    });

    expect(body).toContain('data-part="chat-author"');
    expect(body).toContain('Grace Hopper');
    expect(body).toContain('theirs');
  });

  it('names no one on a line with no author to show', () => {
    const { body } = render(ChatEntry, {
      props: { role: 'owner', text: 'Hi' },
    });

    expect(body).not.toContain('chat-author');
    expect(body).not.toContain('theirs');
  });
});
