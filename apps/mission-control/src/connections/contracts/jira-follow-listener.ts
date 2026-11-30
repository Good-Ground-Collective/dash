/** Told when a person changes what they follow on a Jira site, so other modules can read the site again soon. */
export interface JiraFollowListener {
  followsChanged(props: { connectionId: string }): Promise<void>;
}
