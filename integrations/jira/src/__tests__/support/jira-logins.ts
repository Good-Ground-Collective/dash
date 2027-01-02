/** The invented app address an access token is used at. */
export const appAddress =
  'https://api.atlassian.com/ex/jira/synthetic-cloud-id';

/** Each kind of login, with where its requests for a site go and the header they carry. */
export const jiraLogins = [
  {
    kind: 'an API token',
    login: { email: 'reader@example.com', token: 'synthetic-token' },
    secret: 'synthetic-token',
    addressFor: (site: string) => `https://${site}`,
    authorization: `Basic ${Buffer.from('reader@example.com:synthetic-token').toString('base64')}`,
    redirectPolicy: {},
  },
  {
    kind: 'an access token',
    login: { baseUrl: appAddress, accessToken: 'synthetic-access-token' },
    secret: 'synthetic-access-token',
    addressFor: () => appAddress,
    authorization: 'Bearer synthetic-access-token',
    redirectPolicy: { redirect: 'manual' },
  },
] as const;
