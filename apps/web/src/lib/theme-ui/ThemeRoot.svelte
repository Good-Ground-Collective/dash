<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { Viewer } from '#lib/api/mission-control.ts';
  import type { MyWorkspaces } from '#lib/api/workspaces/workspace-contracts.ts';
  import type { BuildStamp } from '#lib/build/build-stamp.ts';
  import {
    setThemeContext,
    type ThemeContext,
  } from '#lib/theme/theme-context.ts';
  import AppShell from '#lib/shell/AppShell.svelte';
  import type { SidebarChoice } from '#lib/shell/sidebar/sidebar-choice-cookie.ts';
  import {
    SharedThemeLayouts,
    type ThemeLayouts,
  } from '#lib/theme/theme-layouts.ts';
  import type { ThemePreference } from '#lib/theme/theme-preference-reader.ts';

  let {
    saved,
    viewer,
    workspaces,
    build,
    sidebar,
    children,
  }: {
    /** The appearance the server rendered the page in. */
    saved: ThemePreference;
    viewer: Viewer | null;
    workspaces: MyWorkspaces | null;
    build: BuildStamp;
    /** The sidebar the server rendered the page with. */
    sidebar: SidebarChoice;
    children: Snippet;
  } = $props();

  /** Themes that bring their own page layout. None does yet. */
  const themeLayouts: ThemeLayouts = new SharedThemeLayouts({
    shared: AppShell,
    own: {},
  });

  let previewed = $state<ThemePreference | null>(null);

  const theme: ThemeContext = setThemeContext({
    get current() {
      return previewed ?? saved;
    },
    preview: (preference) => {
      previewed = preference;
    },
    settle: () => {
      previewed = null;
    },
  });

  const Layout = $derived(themeLayouts.for(theme.current.theme));

  $effect(() => {
    document.documentElement.dataset['theme'] = theme.current.theme;
    document.documentElement.dataset['mode'] = theme.current.mode;
  });
</script>

<Layout {viewer} {workspaces} {build} {sidebar}>
  {@render children()}
</Layout>
