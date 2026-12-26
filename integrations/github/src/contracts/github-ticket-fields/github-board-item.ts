import type { GithubTicketDetail } from '#src/contracts/github-tracker-response.ts';

type GithubTicketProjectItem = GithubTicketDetail['projectItems'][number];

/** The Project item that says where a ticket stands on the board. */
export class GithubBoardItem {
  /** The item with a Status in the Project `projectId`, or else the first item with one. */
  static of(props: {
    items: GithubTicketDetail['projectItems'];
    projectId: string;
  }): GithubTicketProjectItem | undefined {
    const withStatus = props.items.filter(({ status }) => status !== null);
    return (
      withStatus.find(({ projectId }) => projectId === props.projectId) ??
      withStatus[0]
    );
  }
}
