/** Retired settings URLs that redirect to another page, and the section each one lands on. */
export const movedSettingsPages = [
  {
    from: '/settings/github?connect=error&provider=github&reason=denied',
    to: '/settings/integrations/github?connect=error&provider=github&reason=denied',
    page: '/settings/integrations/github',
  },
  {
    from: '/settings/jira',
    to: '/settings/integrations/jira',
    page: '/settings/integrations/jira',
  },
  {
    from: '/settings/status-mapping',
    to: '/settings/integrations/github',
    page: '/settings/integrations/github',
  },
] as const;
