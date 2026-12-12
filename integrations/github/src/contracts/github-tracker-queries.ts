import { githubRateLimitFields } from '#src/contracts/github-rate-limit/github-rate-limit.ts';

const ticketScalars =
  'id number title url state stateReason closedAt updatedAt';

const statusField = `status: fieldValueByName(name: "Status") {
            ... on ProjectV2ItemFieldSingleSelectValue { name }
          }`;

const epicFields = `${ticketScalars} body labels(first: 20) { nodes { name } }
      assignees(first: 5) { nodes { login name avatarUrl(size: 48) } }`;

const projectsDocument = `
query DashProjects($login: String!, $first: Int!) {
  ${githubRateLimitFields}
  organization(login: $login) {
    projectsV2(first: $first, orderBy: { field: UPDATED_AT, direction: DESC }) {
      pageInfo { hasNextPage }
      nodes {
        id number title url closed updatedAt shortDescription readme
        statusUpdates(first: 1, orderBy: { field: CREATED_AT, direction: DESC }) { nodes { targetDate } }
      }
    }
  }
}`;

const userProjectsDocument = `
query DashUserProjects($login: String!, $first: Int!) {
  ${githubRateLimitFields}
  user(login: $login) {
    projectsV2(first: $first, orderBy: { field: UPDATED_AT, direction: DESC }) {
      pageInfo { hasNextPage }
      nodes {
        id number title url closed updatedAt shortDescription readme
        statusUpdates(first: 1, orderBy: { field: CREATED_AT, direction: DESC }) { nodes { targetDate } }
      }
    }
  }
}`;

const projectsByIdDocument = `
query DashProjectsById($ids: [ID!]!) {
  ${githubRateLimitFields}
  nodes(ids: $ids) {
    ... on ProjectV2 {
      id number title url closed updatedAt shortDescription readme
      statusUpdates(first: 1, orderBy: { field: CREATED_AT, direction: DESC }) { nodes { targetDate } }
    }
  }
}`;

const organizationProjectChoicesDocument = `
query DashOrganizationProjectChoices($login: String!, $first: Int!, $after: String) {
  ${githubRateLimitFields}
  organization(login: $login) {
    projectsV2(first: $first, after: $after, orderBy: { field: UPDATED_AT, direction: DESC }) {
      pageInfo { hasNextPage endCursor }
      nodes { id number title }
    }
  }
}`;

const userProjectChoicesDocument = `
query DashUserProjectChoices($login: String!, $first: Int!, $after: String) {
  ${githubRateLimitFields}
  user(login: $login) {
    projectsV2(first: $first, after: $after, orderBy: { field: UPDATED_AT, direction: DESC }) {
      pageInfo { hasNextPage endCursor }
      nodes { id number title }
    }
  }
}`;

const userProjectItemsDocument = `
query DashUserProjectItems($projectId: ID!, $first: Int!, $after: String, $filter: String!) {
  ${githubRateLimitFields}
  node(id: $projectId) {
    ... on ProjectV2 {
      items(first: $first, after: $after, query: $filter) {
        pageInfo { hasNextPage endCursor }
        nodes {
          type
          priority: fieldValueByName(name: "Priority") {
            ... on ProjectV2ItemFieldSingleSelectValue { name }
          }
          ${statusField}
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
  ${githubRateLimitFields}
  nodes(ids: $ids) {
    __typename
    ... on Issue {
      ${epicFields}
      subIssues(first: $tickets) { totalCount nodes { ${ticketScalars} } }
    }
  }
}`;

const epicsDocument = `
query DashProjectEpics($projectId: ID!, $first: Int!, $after: String, $filter: String!, $tickets: Int!) {
  ${githubRateLimitFields}
  node(id: $projectId) {
    ... on ProjectV2 {
      items(first: $first, after: $after, query: $filter) {
        pageInfo { hasNextPage endCursor }
        nodes {
          priority: fieldValueByName(name: "Priority") {
            ... on ProjectV2ItemFieldSingleSelectValue { name }
          }
          ${statusField}
          targetDate: fieldValueByName(name: "Target date") {
            ... on ProjectV2ItemFieldDateValue { date }
          }
          content {
            __typename
            ... on Issue {
              ${epicFields}
              subIssues(first: $tickets) { totalCount nodes { ${ticketScalars} } }
            }
          }
        }
      }
    }
  }
}`;

const ticketDetailsDocument = `
query DashTicketDetails($ids: [ID!]!) {
  ${githubRateLimitFields}
  nodes(ids: $ids) {
    ... on Issue {
      id
      labels(first: 20) { nodes { name } }
      assignees(first: 10) { nodes { login } }
      projectItems(first: 10) {
        nodes {
          project { id }
          ${statusField}
        }
      }
      comments(last: 1) { nodes { url createdAt author { login } } }
      closedByPullRequestsReferences(first: 5, includeClosedPrs: true) { nodes { url mergedAt author { login } } }
    }
  }
}`;

/**
 * The GraphQL documents the task tracker sends: an organisation's Projects, or the ones
 * followed by node id (`projectsById`), then each
 * Project's `epic`-labelled issues with their Priority and Target date fields and their
 * sub-issues in order, then the labels, assignees, latest comment and closing pull requests of
 * the sub-issues actually found. GitHub prices a nested connection by how many parents could
 * fill it, so those four are asked for once per ticket found, `ticketDetailsBatchSize` at a
 * time (`ticketDetails`), instead of under every possible sub-issue of every epic page. A
 * personal account's Projects are read in two halves: the person's token lists the Projects
 * and which issues sit on them (`userProjects`, `userProjectItems`), and the installation
 * reads those issues and their sub-issues (`projectIssues`), so the token never needs access
 * to repositories. `organizationProjectChoices` and `userProjectChoices` page through the
 * Projects a person may choose to follow, with only what the list shows. Every document selects `rateLimit`. Logins and ids travel as variables,
 * never in the text.
 */
export const githubTrackerQueries = {
  projects: projectsDocument,
  projectsById: projectsByIdDocument,
  organizationProjectChoices: organizationProjectChoicesDocument,
  userProjectChoices: userProjectChoicesDocument,
  epics: epicsDocument,
  ticketDetails: ticketDetailsDocument,
  userProjects: userProjectsDocument,
  userProjectItems: userProjectItemsDocument,
  projectIssues: projectIssuesDocument,
};

/** The most node ids GitHub's `nodes` field answers for in one query. */
export const ticketDetailsBatchSize = 100;
