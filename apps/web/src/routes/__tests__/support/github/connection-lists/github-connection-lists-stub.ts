import { GithubConnectStatusStub } from '#support/github/connect-status/github-connect-status-stub.ts';
import { GithubReviewBotsStub } from '#support/github/review-bots/github-review-bots-stub.ts';
import { GithubTicketLinksStub } from '#support/github/ticket-links/github-ticket-links-stub.ts';

interface StubCall {
  method: string;
  pathname: string;
  body: string;
  signedIn: boolean;
}

interface StubJson {
  status: number;
  body: object;
}

/**
 * The lists Settings keeps per GitHub connection, in memory: its review bots and its ticket links.
 * It also answers the connect status.
 */
export class GithubConnectionListsStub {
  private readonly reviewBots = new GithubReviewBotsStub();
  private readonly ticketLinks = new GithubTicketLinksStub();
  private readonly connectStatus = new GithubConnectStatusStub();

  reset(): void {
    this.reviewBots.reset();
    this.ticketLinks.reset();
    this.connectStatus.reset();
  }

  /**
   * Answers a `…/review-bots`, `…/ticket-links` or `…/connect` request, or `null` for any
   * other path.
   */
  reply(call: StubCall): StubJson | null {
    return (
      this.connectStatus.reply(call) ??
      this.reviewBots.reply(call) ??
      this.ticketLinks.reply(call)
    );
  }
}
