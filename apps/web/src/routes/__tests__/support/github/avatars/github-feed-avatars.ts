interface Authored {
  author: string | null;
}

interface AuthoredLists {
  reviewRequests: Authored[];
  myPullRequests: Authored[];
  recentMerges: Authored[];
  releases: Authored[];
  assignedIssues: Authored[];
}

/** Gives the feed's authors the stub's own avatars, so the page never calls GitHub. Margaret has none, so her items show initials. */
export class GithubFeedAvatars {
  static attach<T extends AuthoredLists>(props: {
    body: T;
    origin: string;
  }): T {
    const withPhotos = <Item extends Authored>(items: Item[]) =>
      items.map((item) => ({
        ...item,
        authorAvatarUrl: GithubFeedAvatars.urlOf({
          author: item.author,
          origin: props.origin,
        }),
      }));
    const { body } = props;
    return {
      ...body,
      reviewRequests: withPhotos(body.reviewRequests),
      myPullRequests: withPhotos(body.myPullRequests),
      recentMerges: withPhotos(body.recentMerges),
      releases: withPhotos(body.releases),
      assignedIssues: withPhotos(body.assignedIssues),
    };
  }

  private static urlOf(props: {
    author: string | null;
    origin: string;
  }): string | null {
    if (
      props.author === null ||
      props.author === 'margaret' ||
      props.author.endsWith('[bot]')
    ) {
      return null;
    }
    return `${props.origin}/integrations/github/__stub/avatars/${props.author}.svg`;
  }
}
