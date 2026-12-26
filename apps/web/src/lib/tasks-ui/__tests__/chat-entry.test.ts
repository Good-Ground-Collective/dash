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

describe('ChatEntry agent text', () => {
  const said = (text: string) =>
    render(ChatEntry, { props: { role: 'agent', text } }).body;

  it('draws paragraphs, lists, code, links and emphasis', () => {
    const body = said(
      'First *soft* and **hard**\n\n- one\n- `two`\n\n```\nrun\n```\n\n[docs](https://example.com)',
    );

    for (const tag of ['<p', '<em>', '<strong>', '<li', '<code', '<pre']) {
      expect(body).toContain(tag);
    }
    expect(body).toContain('href="https://example.com"');
  });

  it('keeps raw HTML and script links as text', () => {
    const body = said(
      '<img src=x onerror=alert(1)> [run](javascript:alert(1))',
    );

    expect(body).not.toContain('<img');
    expect(body).not.toContain('href=');
    expect(body).toContain('&lt;img');
  });

  it('leaves the owner’s Markdown as typed', () => {
    const { body } = render(ChatEntry, {
      props: { role: 'owner', text: '**as typed**' },
    });

    expect(body).toContain('**as typed**');
  });
});

describe('ChatEntry tool lines', () => {
  it('names the tool and folds its input away', () => {
    const { body } = render(ChatEntry, {
      props: { role: 'tool', text: 'src/a.ts', toolName: 'Read' },
    });

    expect(body).toContain('data-part="chat-tool"');
    expect(body).toMatch(/<summary[^>]*>.*Read.*<\/summary>/su);
    expect(body).not.toContain('<details open');
    expect(body).toContain('src/a.ts');
  });
});
