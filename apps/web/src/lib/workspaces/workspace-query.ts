const parameter = 'workspace';

/** An address whose query can be read, whether or not it can be changed. */
export interface AskedAddress {
  searchParams: Pick<URLSearchParams, 'get'>;
}

/** The `workspace` query parameter a push link carries, naming the workspace its page belongs to. */
export interface WorkspaceQuery {
  /** The workspace `url` asks to be opened in, or null when it names none. */
  requestedBy(url: AskedAddress): string | null;
  /**
   * The path and query of `url` without the parameter, safe to redirect to. The rest of the
   * query is kept byte for byte, and a path starting with `//` is written `/.//` so a browser
   * can't read it as the address of another site.
   */
  pathWithout(url: Pick<URL, 'pathname' | 'search'>): string;
}

export class SearchParameterWorkspaceQuery implements WorkspaceQuery {
  requestedBy(url: AskedAddress): string | null {
    return url.searchParams.get(parameter);
  }

  pathWithout(url: Pick<URL, 'pathname' | 'search'>): string {
    const path = url.pathname.startsWith('//')
      ? `/.${url.pathname}`
      : url.pathname;
    const kept = url.search
      .slice(1)
      .split('&')
      .filter((pair) => !new URLSearchParams(`&${pair}`).has(parameter))
      .join('&');

    return kept === '' ? path : `${path}?${kept}`;
  }
}

export const workspaceQuery: WorkspaceQuery =
  new SearchParameterWorkspaceQuery();
