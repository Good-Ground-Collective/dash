import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { LinkedAccountRepository } from '#src/connections/repositories/linked-accounts/linked-account-repository.ts';
import { LinkedLogins } from '#src/connections/services/linked-logins/linked-logins.ts';
import { githubFeedSchema } from '#src/github-feed/contracts/github-feed.ts';
import { FeedSignInRequiredError } from '#src/github-feed/errors.ts';
import type { GithubRecordReader } from '#src/github-feed/repositories/github-records/github-record-reader.ts';
import type { ReviewSnoozeRepository } from '#src/github-feed/repositories/review-snoozes/review-snooze-repository.ts';
import type { WatchedChecksRepository } from '#src/github-feed/repositories/watched-checks/watched-checks-repository.ts';
import type { ReviewBotLists } from '#src/github-feed/services/review-bot-lists/review-bot-lists.ts';
import { GithubFeedAssembly } from '#src/github-feed/services/github-feed-assembly/github-feed-assembly.ts';
import { SnoozedReviewRequests } from '#src/github-feed/services/review-snoozes/snoozed-review-requests.ts';
import { WatchedCheckPolicy } from '#src/github-feed/services/watched-checks/watched-check-policy.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import { SignedInMember } from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

/** `GET /integrations/github/feed`: the GitHub work of the signed-in person's active workspace, read from what the last reconcile stored, with what is theirs picked out by their linked GitHub login and, on a guest connection they added, its token's login too, their watched checks applied, their snoozed review requests marked and each connection's review bots choosing the bot verdicts. */
export class FeedRoutes {
  private readonly reader: GithubRecordReader;
  private readonly checks: WatchedChecksRepository;
  private readonly snoozes: ReviewSnoozeRepository;
  private readonly reviewBots: ReviewBotLists;
  private readonly members: SignedInMember;
  private readonly logins: LinkedLogins;

  constructor(props: {
    reader: GithubRecordReader;
    checks: WatchedChecksRepository;
    snoozes: ReviewSnoozeRepository;
    reviewBots: ReviewBotLists;
    linkedAccounts: Pick<LinkedAccountRepository, 'find'>;
    identity: Pick<Identity, 'session'>;
    workspaces: Pick<WorkspaceRepository, 'membership'>;
  }) {
    this.reader = props.reader;
    this.checks = props.checks;
    this.snoozes = props.snoozes;
    this.reviewBots = props.reviewBots;
    this.members = new SignedInMember(props);
    this.logins = new LinkedLogins(props);
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/integrations/github/feed',
      { schema: { response: { 200: githubFeedSchema } } },
      async (request) => {
        const member = await this.members.inActiveWorkspace(request);
        if (member === null) {
          throw new FeedSignInRequiredError();
        }
        const { userId, workspaceId } = member;

        const [records, rules, overrides, snoozes, readerLogin] =
          await Promise.all([
            this.reader.recordsFor({ workspaceId }),
            this.checks.rulesFor({ userId }),
            this.checks.overridesFor({ userId }),
            this.snoozes.activeFor({ userId, now: new Date() }),
            this.logins.githubLoginOf({ userId }),
          ]);

        const reviewBots = await this.reviewBots.forConnections({
          workspaceId,
          connectionIds: records.map(({ connectionId }) => connectionId),
        });

        const feed = GithubFeedAssembly.assemble(records, {
          readerUserId: userId,
          readerLogin,
          policy: new WatchedCheckPolicy({ rules, overrides }),
          snoozes,
          reviewBots,
        });

        try {
          await this.snoozes.forgetMoved({
            userId,
            snoozes: SnoozedReviewRequests.moved({
              requests: feed.reviewRequests,
              snoozes,
            }),
          });
        } catch (err) {
          request.log.warn(
            { err },
            'Could not forget review snoozes whose head moved; the feed is unaffected',
          );
        }

        return feed;
      },
    );
  }
}
