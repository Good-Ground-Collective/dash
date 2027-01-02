import { ChatMessageEditCases } from '#src/tasks/__tests__/support/cases/chat-edit/chat-message-edit-cases.ts';
import { ChatMessageCases } from '#src/tasks/__tests__/support/cases/chat-message-cases.ts';
import { ChatMessageSettingsCases } from '#src/tasks/__tests__/support/cases/chat-settings/chat-message-settings-cases.ts';
import { ChatMessageSettingsDatabaseCases } from '#src/tasks/__tests__/support/cases/chat-settings/chat-message-settings-database-cases.ts';
import { TranscriptWorkspaceCases } from '#src/tasks/__tests__/support/cases/transcript-workspace/transcript-workspace-cases.ts';
import { TaskWorlds } from '#src/tasks/__tests__/support/task-worlds.ts';

TaskWorlds.behaves({
  databaseName: 'dash_test_task_chat_messages',
  cases: (world) => {
    ChatMessageCases.define(world);
    ChatMessageEditCases.define(world);
    ChatMessageSettingsCases.define(world);
  },
  databaseCases: (database) => {
    TranscriptWorkspaceCases.defineOwnerLines(database);
    ChatMessageSettingsDatabaseCases.define(database);
  },
});
