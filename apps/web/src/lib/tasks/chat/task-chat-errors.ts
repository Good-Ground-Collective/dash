/** An image would not upload, for the reason `cause`. */
export class ImageUploadError extends Error {
  override name = 'ImageUploadError';

  constructor(cause: unknown) {
    super('An image would not upload', { cause });
  }
}
