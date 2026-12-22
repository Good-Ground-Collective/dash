/** What an owner may attach to one chat message: up to 4 PNG, JPEG or WebP images of at most 5 MB each, the same limits Mission Control holds the upload to. */
export class ChatAttachments {
  static readonly MAX_IMAGES = 4;
  static readonly MAX_BYTES = 5 * 1024 * 1024;
  static readonly TYPES: readonly string[] = [
    'image/png',
    'image/jpeg',
    'image/webp',
  ];
  /** The picker's `accept`, which on a phone offers the photo library and the camera. */
  static readonly ACCEPT = ChatAttachments.TYPES.join(',');

  /** Why `file` can't join the `held` images already on the message, or `null` when it can. Said before anything uploads. */
  static refusalFor(props: {
    held: number;
    file: Pick<File, 'name' | 'type' | 'size'>;
  }): string | null {
    const { held, file } = props;
    if (held >= ChatAttachments.MAX_IMAGES) {
      return `A message takes up to ${String(ChatAttachments.MAX_IMAGES)} images. Remove one to add ${file.name}.`;
    }
    if (!ChatAttachments.TYPES.includes(file.type)) {
      return `${file.name} isn’t a PNG, JPEG or WebP image.`;
    }
    if (file.size > ChatAttachments.MAX_BYTES) {
      return `${file.name} is over 5 MB.`;
    }
    return null;
  }
}
