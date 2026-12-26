/**
 * SvelteKit's `$app/navigation` as unit tests see it: server rendering never navigates, so a
 * component that imports it only needs the names to resolve.
 */
class UnvisitedNavigation {
  static goto(): Promise<void> {
    return Promise.resolve();
  }
}

export const goto = UnvisitedNavigation.goto;
