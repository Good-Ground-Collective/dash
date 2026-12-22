import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatAttachmentsSvelte } from '#lib/tasks/chat/chat-attachments.svelte.ts';

const created: string[] = [];
const revoked: string[] = [];

class Pictures {
  static of(name: string, type = 'image/png'): File {
    return new File(['bytes'], name, { type });
  }
}

beforeEach(() => {
  created.length = 0;
  revoked.length = 0;
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
    const url = `blob:preview-${String(created.length)}`;
    created.push(url);
    return url;
  });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url) => {
    revoked.push(url);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('ChatAttachmentsSvelte', () => {
  it('previews up to four images and refuses the fifth with a reason, uploading nothing', () => {
    const attachments = new ChatAttachmentsSvelte();

    attachments.add(['a', 'b', 'c', 'd', 'e'].map((name) => Pictures.of(name)));

    expect(attachments.picked.map(({ file }) => file.name)).toEqual([
      'a',
      'b',
      'c',
      'd',
    ]);
    expect(attachments.refusal).toContain('up to 4 images');
    expect(created).toHaveLength(4);
  });

  it('refuses another type without a preview, and keeps the others', () => {
    const attachments = new ChatAttachmentsSvelte();

    attachments.add([Pictures.of('a.gif', 'image/gif'), Pictures.of('b.png')]);

    expect(attachments.picked.map(({ file }) => file.name)).toEqual(['b.png']);
    expect(attachments.refusal).toBe('a.gif isn’t a PNG, JPEG or WebP image.');
  });

  it('revokes a preview when its image is removed, and the rest when cleared', () => {
    const attachments = new ChatAttachmentsSvelte();
    attachments.add([Pictures.of('a'), Pictures.of('b')]);
    const first = attachments.picked[0]!;

    attachments.remove(first.key);
    expect(revoked).toEqual([first.previewUrl]);
    expect(attachments.picked.map(({ file }) => file.name)).toEqual(['b']);

    attachments.clear();
    expect(revoked).toEqual(created);
    expect(attachments.picked).toEqual([]);
  });

  it('drops only the images that were sent, keeping one added while they went', () => {
    const attachments = new ChatAttachmentsSvelte();
    attachments.add([Pictures.of('a'), Pictures.of('b')]);
    const sent = attachments.picked;
    attachments.add([Pictures.of('c')]);

    attachments.removeSent(sent);

    expect(attachments.picked.map(({ file }) => file.name)).toEqual(['c']);
    expect(revoked).toEqual(sent.map(({ previewUrl }) => previewUrl));
  });
});
