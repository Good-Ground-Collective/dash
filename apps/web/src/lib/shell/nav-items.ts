import type { ShellIconName } from '#lib/shell/shell-icon-paths.ts';

export interface NavItem {
  label: string;
  href: string;
  icon: ShellIconName;
  available: boolean;
}

export const navItems: readonly NavItem[] = [
  { label: 'Home', href: '/', icon: 'home', available: true },
  {
    label: 'Objectives',
    href: '/objectives',
    icon: 'objectives',
    available: true,
  },
  { label: 'Tasks', href: '/tasks', icon: 'tasks', available: true },
  { label: 'Agents', href: '/agents', icon: 'agents', available: true },
  {
    label: 'Artifacts',
    href: '/artifacts',
    icon: 'artifacts',
    available: true,
  },
  { label: 'GitHub', href: '/github', icon: 'github', available: true },
  { label: 'Benches', href: '/benches', icon: 'benches', available: true },
];

/** Whether a URL is a nav entry's page or one beneath it. */
export class NavItems {
  /** Whether `pathname` is `href` or a page under it. Home matches only itself. */
  static isCurrent(props: { pathname: string; href: string }): boolean {
    if (props.href === '/') return props.pathname === '/';
    return (
      props.pathname === props.href ||
      props.pathname.startsWith(`${props.href}/`)
    );
  }

  /** The entries the navigation lists, in order. A page that isn't built has no link, so an icon alone would say nothing about it. */
  static listed(props: {
    items: readonly NavItem[];
    iconOnly: boolean;
  }): readonly NavItem[] {
    return props.items.filter((item) => item.available || !props.iconOnly);
  }

  /** The longest of `hrefs` that `pathname` is current for, or undefined when none is. */
  static mostSpecific(props: {
    pathname: string;
    hrefs: readonly string[];
  }): string | undefined {
    return props.hrefs
      .filter((href) => NavItems.isCurrent({ pathname: props.pathname, href }))
      .reduce<string | undefined>(
        (best, href) =>
          best === undefined || href.length > best.length ? href : best,
        undefined,
      );
  }
}
