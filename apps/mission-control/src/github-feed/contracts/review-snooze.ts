/** A person's snooze on one review request, which counts only while the pull request's head is still `headSha`. */
export interface ReviewSnooze {
  pullRequestId: string;
  headSha: string;
  until: Date;
}
