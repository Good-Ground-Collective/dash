import { githubRateLimitFields } from '#src/contracts/github-rate-limit/github-rate-limit.ts';

const ticketScalars =
  'id number title url state stateReason closedAt updatedAt repository { owner { login } }';

const statusField = `status: fieldValueByName(name: "Status") {
            ... on ProjectV2ItemFieldSingleSelectValue { name }
          }`;

const epicFields = `${ticketScalars} body labels(first: 20) { nodes { name } }
      assignees(first: 5) { nodes { login name avatarUrl(size: 48) } }`;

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

const ticketConnections = `comments(last: 1) { nodes { url createdAt author { login } } }
      closedByPullRequestsReferences(first: 5, includeClosedPrs: true) { nodes { url mergedAt author { login } } }
      blockedBy(first: 20) { nodes { id } }`;

const mappedFieldVariables =
  '$priorityField: String!, $dueField: String!, $withPriority: Boolean!, $withDue: Boolean!';

const mappedProjectField = `mappedPriority: field(name: $priorityField) @include(if: $withPriority) {
              ... on ProjectV2SingleSelectField { name }
            }`;

const mappedItemValues = `priorityValue: fieldValueByName(name: $priorityField) @include(if: $withPriority) {
            ... on ProjectV2ItemFieldSingleSelectValue { name }
          }
          dueValue: fieldValueByName(name: $dueField) @include(if: $withDue) {
            ... on ProjectV2ItemFieldDateValue { date }
          }`;

const ticketDetailsDocument = `
query DashTicketDetails($ids: [ID!]!) {
  ${githubRateLimitFields}
  nodes(ids: $ids) {
    ... on Issue {
      id
      body
      labels(first: 20) { nodes { name } }
      assignees(first: 10) { nodes { login } }
      projectItems(first: 10) {
        nodes {
          project { id }
          updatedAt
          ${statusField}
        }
      }
      ${ticketConnections}
    }
  }
}`;

const mappedTicketDetailsDocument = `
query DashMappedTicketDetails($ids: [ID!]!, ${mappedFieldVariables}) {
  ${githubRateLimitFields}
  nodes(ids: $ids) {
    ... on Issue {
      id
      body
      labels(first: 20) { nodes { name } }
      assignees(first: 10) { nodes { login } }
      projectItems(first: 10) {
        nodes {
          project {
            id
            ${mappedProjectField}
          }
          updatedAt
          ${statusField}
          ${mappedItemValues}
        }
      }
      ${ticketConnections}
    }
  }
}`;

const projectTicketFieldsDocument = `
query DashProjectTicketFields($projectId: ID!, $first: Int!, $after: String, ${mappedFieldVariables}) {
  ${githubRateLimitFields}
  node(id: $projectId) {
    ... on ProjectV2 {
      ${mappedProjectField}
      items(first: $first, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes {
          ${mappedItemValues}
          content { ... on Issue { id } }
        }
      }
    }
  }
}`;

const projectFieldsDocument = `
query DashProjectFields($projectId: ID!) {
  ${githubRateLimitFields}
  node(id: $projectId) {
    ... on ProjectV2 {
      fields(first: 50) {
        nodes {
          ... on ProjectV2FieldCommon { id name dataType }
          ... on ProjectV2SingleSelectField { options { name } }
        }
      }
    }
  }
}`;

/**
 * The GraphQL documents the task tracker and the field reader send: the Projects followed, by node
 * id (`projectsById`), then each Project's `epic`-labelled issues with their Priority and Target
 * date fields and their sub-issues in order, then the body, labels, assignees, latest comment,
 * closing pull requests and blocking issues of the sub-issues actually found. Bodies are asked for
 * only there, by id, so one answer holds at most `ticketDetailsBatchSize` of them. GitHub prices a nested
 * connection by how many parents could fill it, so those are asked for once per ticket found,
 * `ticketDetailsBatchSize` at a time (`ticketDetails`), instead of under every possible sub-issue
 * of every epic page. When the Project's owner has mapped fields, the details also select the
 * values of those fields by name from each Project item (`mappedTicketDetails`); a personal
 * account's items are read with the person's token instead (`projectTicketFields`), since the
 * installation can't see them. A personal account's Projects are read in two halves: the person's token
 * looks the Projects up and finds which issues sit on them (`projectsById`, `userProjectItems`),
 * and the installation reads those issues and their sub-issues (`projectIssues`), so the token
 * never needs access to repositories. `organizationProjectChoices` and `userProjectChoices` page
 * through the Projects a person may choose to follow, with only what the list shows.
 * `projectFields` reads the fields one Project defines, with the options of its single-select ones.
 * Every document selects `rateLimit`. Logins and ids travel as variables, never in the text.
 */
export const githubTrackerQueries = {
  projectsById: projectsByIdDocument,
  organizationProjectChoices: organizationProjectChoicesDocument,
  userProjectChoices: userProjectChoicesDocument,
  epics: epicsDocument,
  ticketDetails: ticketDetailsDocument,
  mappedTicketDetails: mappedTicketDetailsDocument,
  projectTicketFields: projectTicketFieldsDocument,
  userProjectItems: userProjectItemsDocument,
  projectIssues: projectIssuesDocument,
  projectFields: projectFieldsDocument,
};

/** The most node ids GitHub's `nodes` field answers for in one query. */
export const ticketDetailsBatchSize = 100;
