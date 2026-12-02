UPDATE "needs_you_item" SET "resolved_at" = now() WHERE "resolved_at" IS NULL AND "kind" IN ('orphaned_objective', 'jira_due_issue');
