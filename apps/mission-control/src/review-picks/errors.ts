export class ReviewPickRetentionNotRegisteredError extends Error {
  override name = 'ReviewPickRetentionNotRegisteredError';

  constructor() {
    super('Register the review pick spend retention workflow before using it');
  }
}
