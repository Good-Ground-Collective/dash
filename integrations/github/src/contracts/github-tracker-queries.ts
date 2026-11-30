const issueFields =
  'id number title url state closedAt updatedAt labels(first: 20) { nodes { name } }';

const ticketFields = `
  ${issueFields}
  assignees(first: 10) { nodes { login } }
  comments(last: 1) { nodes { url createdAt author { login } } }
  closedByPullRequestsReferences(first: 5, includeClosedPrs: true) { nodes { url mergedAt author { login } } }`;

const projectsDocument = `
query DashProjects($login: String!, $first: Int!) {
  organization(login: $login) {
    projectsV2(first: $first, orderBy: { field: UPDATED_AT, direction: DESC }) {
      pageInfo { hasNextPage }
      nodes {
        id number title url closed updatedAt
        statusUpdates(first: 1, orderBy: { field: CREATED_AT, direction: DESC }) { nodes { targetDate } }
      }
    }
  }
}`;

const userProjectsDocument = `
query DashUserProjects($login: String!, $first: Int!) {
  user(login: $login) {
    projectsV2(first: $first, orderBy: { field: UPDATED_AT, direction: DESC }) {
      pageInfo { hasNextPage }
      nodes {
        id number title url closed updatedAt
        statusUpdates(first: 1, orderBy: { field: CREATED_AT, direction: DESC }) { nodes { targetDate } }
      }
    }
  }
}`;

const userProjectItemsDocument = `
query DashUserProjectItems($projectId: ID!, $first: Int!, $after: String, $filter: String!) {
  node(id: $projectId) {
    ... on ProjectV2 {
      items(first: $first, after: $after, query: $filter) {
        pageInfo { hasNextPage endCursor }
        nodes {
          type
          priority: fieldValueByName(name: "Priority") {
            ... on ProjectV2ItemFieldSingleSelectValue { name }
          }
          targetDate: fieldValueByName(name: "Target date") {
            ... on ProjectV2ItemFieldDateValue { date }
          }
          content {
            __typename
            ... on Issue { id }
          }
        }
      }
    }
  }
}`;

const projectIssuesDocument = `
query DashProjectIssues($ids: [ID!]!, $tickets: Int!) {
  nodes(ids: $ids) {
    __typename
    ... on Issue {
      ${issueFields}
      subIssues(first: $tickets) { totalCount nodes { ${ticketFields} } }
    }
  }
}`;

const epicsDocument = `
query DashProjectEpics($projectId: ID!, $first: Int!, $after: String, $filter: String!, $tickets: Int!) {
  node(id: $projectId) {
    ... on ProjectV2 {
      items(first: $first, after: $after, query: $filter) {
        pageInfo { hasNextPage endCursor }
        nodes {
          priority: fieldValueByName(name: "Priority") {
            ... on ProjectV2ItemFieldSingleSelectValue { name }
          }
          targetDate: fieldValueByName(name: "Target date") {
            ... on ProjectV2ItemFieldDateValue { date }
          }
          content {
            __typename
            ... on Issue {
              ${issueFields}
              subIssues(first: $tickets) { totalCount nodes { ${ticketFields} } }
            }
          }
        }
      }
    }
  }
}`;

/**
 * The GraphQL documents the task tracker sends: an organisation's Projects, then each
 * Project's `epic`-labelled issues with their Priority and Target date fields and their
 * sub-issues in order. A personal account's Projects are read in two halves: the person's
 * token lists the Projects and which issues sit on them (`userProjects`, `userProjectItems`),
 * and the installation reads those issues and their sub-issues (`projectIssues`), so the token
 * never needs access to repositories. Logins and ids travel as variables, never in the text.
 */
export const githubTrackerQueries = {
  projects: projectsDocument,
  epics: epicsDocument,
  userProjects: userProjectsDocument,
  userProjectItems: userProjectItemsDocument,
  projectIssues: projectIssuesDocument,
};
