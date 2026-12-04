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

/** The lists Settings keeps per GitHub connection, in memory: its review bots and its ticket links. */
export class GithubConnectionListsStub {
  private readonly reviewBots = new GithubReviewBotsStub();
  private readonly ticketLinks = new GithubTicketLinksStub();

  reset(): void {
    this.reviewBots.reset();
    this.ticketLinks.reset();
  }

  /** Answers a `…/review-bots` or `…/ticket-links` request, or `null` when the path is neither. */
  reply(call: StubCall): StubJson | null {
    return this.reviewBots.reply(call) ?? this.ticketLinks.reply(call);
  }
}
