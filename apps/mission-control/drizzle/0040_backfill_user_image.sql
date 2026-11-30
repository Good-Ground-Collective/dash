UPDATE "user"
SET "image" = 'https://avatars.githubusercontent.com/u/' || "linked_account"."external_id" || '?v=4&s=72'
FROM "linked_account"
WHERE "linked_account"."user_id" = "user"."id"
  AND "linked_account"."provider" = 'github'
  AND "linked_account"."external_id" ~ '^[0-9]+$'
  AND "user"."image" IS NULL;
