import { describe, expect, it } from 'vitest';
import { ChatAttachments } from '#lib/tasks/chat/chat-attachments.ts';

const png = { name: 'screen.png', type: 'image/png', size: 1024 };

describe('ChatAttachments.refusalFor', () => {
  it('takes PNG, JPEG and WebP images up to 5 MB', () => {
    for (const type of ['image/png', 'image/jpeg', 'image/webp']) {
      expect(
        ChatAttachments.refusalFor({ held: 0, file: { ...png, type } }),
      ).toBeNull();
    }
    expect(
      ChatAttachments.refusalFor({
        held: 3,
        file: { ...png, size: ChatAttachments.MAX_BYTES },
      }),
    ).toBeNull();
  });

  it('refuses a fifth image and names the file', () => {
    const refusal = ChatAttachments.refusalFor({ held: 4, file: png });

    expect(refusal).toContain('up to 4 images');
    expect(refusal).toContain('screen.png');
  });

  it('refuses another type', () => {
    expect(
      ChatAttachments.refusalFor({
        held: 0,
        file: { ...png, name: 'a.gif', type: 'image/gif' },
      }),
    ).toBe('a.gif isn’t a PNG, JPEG or WebP image.');
  });

  it('refuses a file over 5 MB', () => {
    expect(
      ChatAttachments.refusalFor({
        held: 0,
        file: { ...png, size: ChatAttachments.MAX_BYTES + 1 },
      }),
    ).toBe('screen.png is over 5 MB.');
  });

  it('offers the three types to a phone’s picker', () => {
    expect(ChatAttachments.ACCEPT).toBe('image/png,image/jpeg,image/webp');
  });
});
