import { MediaQuery } from 'svelte/reactivity';

/**
 * Whether the window is wide enough for the navigation to be a sidebar. The server assumes it is not.
 * The shell components' `@media` rules repeat the same 73rem, so change them together.
 */
export const sidebarBreakpoint = new MediaQuery('width >= 73rem', false);
