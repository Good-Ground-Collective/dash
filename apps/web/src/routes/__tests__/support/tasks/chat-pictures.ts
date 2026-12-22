/** The image files the chat's specs attach. */
export class ChatPictures {
  /** A one pixel PNG. */
  static readonly BYTES = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
  );

  /** A PNG as the picker hands it over. */
  static png(name: string) {
    return { name, mimeType: 'image/png', buffer: ChatPictures.BYTES };
  }
}
