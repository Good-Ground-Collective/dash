export class PullReviewSubmissionRaceError extends Error {
  override name = 'PullReviewSubmissionRaceError';

  constructor() {
    super(
      'A review submission with this key vanished between the insert and the read.',
    );
  }
}
