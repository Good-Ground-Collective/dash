/**
 * The GitHub webhook events that carry text someone wrote, with the actions that write or
 * change it. Reviews and the bodies of issues and pull requests are already delivered for the
 * feed; comments, and the review comments on a pull request's diff, need the App subscribed
 * to `issue_comment` and `pull_request_review_comment`. `review_requested` is read so the
 * notice a review was requested is recognised as noise.
 */
export const mentionWebhookEvents: readonly {
  event: string;
  actions: readonly string[];
}[] = [
  { event: 'issue_comment', actions: ['created', 'edited'] },
  { event: 'pull_request_review_comment', actions: ['created', 'edited'] },
  { event: 'pull_request_review', actions: ['submitted', 'edited'] },
  { event: 'issues', actions: ['opened', 'edited'] },
  {
    event: 'pull_request',
    actions: ['opened', 'edited', 'review_requested'],
  },
];
