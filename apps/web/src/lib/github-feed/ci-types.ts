import type { FeedBadge } from '#lib/github-feed/feed-rows.ts';

export const ciTileKeys = ['watched', 'pulls', 'running', 'unwatched'] as const;

export type CiTileKey = (typeof ciTileKeys)[number];

export type CiTileTone = 'bad' | 'neutral';

export interface CiTile {
  key: CiTileKey;
  label: string;
  count: number;
  detail: string;
  tone: CiTileTone;
  panel: string;
}

export type CiSquareState = 'failing' | 'running' | 'passing' | 'unwatched';

/** One default branch in the repo grid. `name` is what a screen reader says, such as “acme/web: Deploy to Staging failing”. */
export interface CiSquare {
  repository: string;
  state: CiSquareState;
  name: string;
  panel: string;
  failingChecks?: FailingCheckSet;
}

/** A failing check as the check modal shows it. `href` is where GitHub shows it. */
export interface FailingCheck {
  name: string;
  repository: string;
  branch: string;
  headSha: string;
  href: string;
  jobId: number | null;
  description: string | null;
}

/** The failing checks one click opens in the check modal, which moves between them. `repoPanel` is the slide-out listing every check on the repository, when there is one. */
export interface FailingCheckSet {
  checks: FailingCheck[];
  repoPanel: string | null;
}

/** A slide-out row. `failingCheck` opens that check and `failingChecks` all of a pull request's; either way `href` stays as the GitHub link. */
export interface CiRow {
  id: string;
  title: string;
  context: string;
  detail: string | null;
  href: string;
  badges: FeedBadge[];
  failingCheck?: FailingCheck;
  failingChecks?: FailingCheckSet;
}

export interface CiPanelGroup {
  heading: string | null;
  rows: CiRow[];
}

/** What a slide-out shows: a heading, a monospace line under it, its lists and a footer note. */
export interface CiPanel {
  id: string;
  title: string;
  meta: string;
  empty: string | null;
  groups: CiPanelGroup[];
  note: string;
}

/** A line in “Needs a look”. Choosing it opens its failing checks in the check modal. */
export interface CiAttention {
  id: string;
  title: string;
  detail: string;
  failingChecks: FailingCheckSet;
}
