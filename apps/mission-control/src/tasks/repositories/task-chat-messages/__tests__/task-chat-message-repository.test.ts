import { ChatMessageEditCases } from '#src/tasks/__tests__/support/cases/chat-edit/chat-message-edit-cases.ts';
import { ChatMessageCases } from '#src/tasks/__tests__/support/cases/chat-message-cases.ts';
import { TaskWorlds } from '#src/tasks/__tests__/support/task-worlds.ts';

TaskWorlds.behaves({
  databaseName: 'dash_test_task_chat_messages',
  cases: (world) => {
    ChatMessageCases.define(world);
    ChatMessageEditCases.define(world);
  },
});
