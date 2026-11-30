/** Told when a person changes which GitHub Projects they follow on a connection, so other modules can read the connection again soon. */
export interface GithubProjectFollowListener {
  followsChanged(props: { connectionId: string }): Promise<void>;
}
