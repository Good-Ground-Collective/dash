import { request } from '@octokit/request';

import { appConfig } from '#src/__tests__/support/fake-github.ts';
import type { GithubRequest } from '#src/contracts/github-request.ts';
import { GithubPullDiff } from '#src/services/github-pull-diff/github-pull-diff.ts';

const pullPath = '/repos/acme-labs/storefront/pulls/7';
const filesPath = `${pullPath}/files`;

interface RecordedFilesCall {
  path: string;
  page: string | null;
  perPage: string | null;
  authorization: string | null;
}

/** One file of a pull request as GitHub lists it. */
interface ListedFile {
  filename: string;
  status: 'modified';
  additions: number;
  deletions: number;
  patch: string;
}

/** Stands in for api.github.com's pull request files behind an injected `@octokit/request`, serving `files` a hundred to a page. The pull request answers its head, and every read of the files answers 200 unless given a refusal. */
export class FakeGithubPullFiles {
  readonly calls: RecordedFilesCall[] = [];
  headSha = 'a1b2c3d4e5f6';
  files: ListedFile[] = FakeGithubPullFiles.modifiedFiles(['src/app.ts']);
  refusal: { status: number; headers: Record<string, string> } | null = null;
  /** The head the pull request answers from its second read on, as when a push lands mid-read. */
  movedHeadSha: string | null = null;
  private pullReads = 0;

  /** Makes every read of the files answer with `status` and `headers`. */
  refuseWith(props: {
    status: number;
    headers?: Record<string, string>;
  }): this {
    this.refusal = { status: props.status, headers: props.headers ?? {} };
    return this;
  }

  diff(): GithubPullDiff {
    return new GithubPullDiff({
      appId: appConfig.appId,
      privateKey: appConfig.privateKey,
      request: this.request(),
    });
  }

  /** The reads of the files, leaving out the installation token exchange. */
  filesReads(): RecordedFilesCall[] {
    return this.calls.filter(({ path }) => path === filesPath);
  }

  private request(): GithubRequest {
    return request.defaults({
      headers: { 'user-agent': 'dash-test' },
      request: {
        fetch: async (input: string | URL, init: RequestInit) =>
          this.answer({ url: new URL(input), init }),
      },
    });
  }

  private answer(props: { url: URL; init: RequestInit }): Response {
    const { url, init } = props;
    this.calls.push({
      path: url.pathname,
      page: url.searchParams.get('page'),
      perPage: url.searchParams.get('per_page'),
      authorization: new Headers(init.headers).get('authorization'),
    });

    if (url.pathname.endsWith('/access_tokens')) {
      return Response.json(
        {
          token: 'ghs_installation',
          expires_at: '2099-01-01T00:00:00Z',
          permissions: { pull_requests: 'read' },
          repository_selection: 'selected',
        },
        { status: 201 },
      );
    }
    if (url.pathname === pullPath) {
      this.pullReads += 1;
      const sha =
        this.pullReads > 1 && this.movedHeadSha !== null
          ? this.movedHeadSha
          : this.headSha;
      return Response.json({ head: { sha } });
    }
    if (url.pathname !== filesPath) {
      return Response.json({ message: 'Not Found' }, { status: 404 });
    }
    if (this.refusal !== null) {
      return Response.json(
        { message: 'refused' },
        { status: this.refusal.status, headers: this.refusal.headers },
      );
    }

    const page = Number(url.searchParams.get('page'));
    const lastPage = Math.ceil(this.files.length / 100);
    return Response.json(this.files.slice((page - 1) * 100, page * 100), {
      headers:
        lastPage > 1
          ? {
              link: `<https://api.github.com/repositories/1/pulls/7/files?per_page=100&page=${String(lastPage)}>; rel="last"`,
            }
          : {},
    });
  }

  /** Files named `names`, each with a one-line change. */
  static modifiedFiles(names: readonly string[]): ListedFile[] {
    return names.map((filename) => ({
      filename,
      status: 'modified',
      additions: 1,
      deletions: 1,
      patch: `@@ -1 +1 @@\n-before ${filename}\n+after ${filename}`,
    }));
  }

  /** `count` files named `file-0.ts` onwards, each with a one-line change. */
  static manyModifiedFiles(count: number): ListedFile[] {
    return FakeGithubPullFiles.modifiedFiles(
      Array.from({ length: count }, (_, index) => `file-${String(index)}.ts`),
    );
  }
}
