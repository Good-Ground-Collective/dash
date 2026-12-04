import {
  FakeGuestGithub,
  type GuestJson,
  type GuestReply,
} from '#src/__tests__/support/fake-guest-github.ts';
import { EtagGithubConditionalReads } from '#src/services/github-guest/github-conditional-reads.ts';
import {
  GithubGuestPullDiff,
  guestPullDiffRememberedAnswers,
} from '#src/services/github-guest/github-guest-pull-diff.ts';

const connectionId = '5b0e4d1c-0000-4000-8000-000000000001';
export const guestDiffToken = 'github_pat_acme_labs_fake';
export const pullPath = '/repos/acme-labs/storefront/pulls/7';
export const filesPath = `${pullPath}/files`;
export { guestPullDiffRememberedAnswers };
export const guestDiffHeadSha = '9f8e7d6c5b4a';

/** A guest read of the files of pull request 7 of `acme-labs/storefront`, whose head is `guestDiffHeadSha`, with GitHub answering 404 to its files unless a test routes otherwise. */
export class GuestPullDiffFixture {
  readonly github = new FakeGuestGithub();
  readonly diff: GithubGuestPullDiff;
  private readonly connectionId: string;
  private movedHeadSha: string | null = null;
  private pullReads = 0;

  constructor(props: { maxEntries?: number; connectionId?: string } = {}) {
    this.connectionId = props.connectionId ?? connectionId;
    this.diff = new GithubGuestPullDiff({
      reads: new EtagGithubConditionalReads({
        transport: this.github.transport,
        maxEntries: props.maxEntries,
      }),
    });
    this.github.on({
      method: 'GET',
      path: pullPath,
      reply: () => {
        this.pullReads += 1;
        const sha =
          this.pullReads > 1 && this.movedHeadSha !== null
            ? this.movedHeadSha
            : guestDiffHeadSha;
        return { body: { head: { sha } } };
      },
    });
  }

  /** From the second read of the pull request on, GitHub answers this head, as when a push lands mid-read. */
  moveHeadTo(sha: string): this {
    this.movedHeadSha = sha;
    return this;
  }

  /** Every GET of the files answers `reply`. */
  answer(reply: GuestReply): this {
    this.github.on({ method: 'GET', path: filesPath, reply });
    return this;
  }

  /** The `files` served a hundred to a page, with a `link` header naming the last page, and an `etag` per page when `withEtags`. */
  pagedFiles(files: GuestJson[], withEtags = false): this {
    const lastPage = Math.max(1, Math.ceil(files.length / 100));
    this.github.on({
      method: 'GET',
      path: filesPath,
      reply: (call) => {
        const page = Number(call.query.get('page'));
        const etag = withEtags ? { etag: `"page-${String(page)}"` } : {};
        return {
          body: files.slice((page - 1) * 100, page * 100),
          headers:
            lastPage > 1
              ? {
                  ...etag,
                  link: `<https://api.github.com/repositories/1/pulls/7/files?per_page=100&page=${String(lastPage)}>; rel="last"`,
                }
              : etag,
        };
      },
    });
    return this;
  }

  /** The `page` of each GET of the files, in the order they were sent. */
  pagesRead(): string[] {
    return this.github
      .callsTo({ method: 'GET', path: filesPath })
      .map(({ query }) => query.get('page') ?? '');
  }

  read(maxBytes = 120_000) {
    return this.readAs(this.connectionId, maxBytes);
  }

  /** A read as the connection `connectionId`, whose remembered answers are its own. */
  readAs(connectionId: string, maxBytes = 120_000) {
    return this.diff.read({
      connectionId,
      token: guestDiffToken,
      repository: 'acme-labs/storefront',
      number: 7,
      maxBytes,
    });
  }

  static file(
    filename: string,
    overrides: Record<string, GuestJson> = {},
  ): GuestJson {
    return {
      filename,
      status: 'modified',
      additions: 1,
      deletions: 1,
      patch: `@@ -1 +1 @@\n-before ${filename}\n+after ${filename}`,
      ...overrides,
    };
  }

  /** A file GitHub sends no `patch` for. */
  static binaryFile(filename: string): GuestJson {
    return { filename, status: 'modified', additions: 0, deletions: 0 };
  }

  /** Files `file-1.ts` to `file-<count>.ts`. */
  static files(count: number): GuestJson[] {
    return Array.from({ length: count }, (_, index) =>
      GuestPullDiffFixture.file(`file-${String(index + 1)}.ts`),
    );
  }
}
