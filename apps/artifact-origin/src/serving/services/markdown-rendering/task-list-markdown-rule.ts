import type { MarkdownIt, Token } from 'markdown-it';

import type { MarkdownRule } from '#src/serving/services/markdown-rendering/markdown-rule.ts';

const taskMarker = /^\[([ xX])\][ \t]+/u;
const listOpenings = new Set(['bullet_list_open', 'ordered_list_open']);
const listClosings = new Set(['bullet_list_close', 'ordered_list_close']);

/** Shows `- [ ]` and `- [x]` list items as disabled checkboxes. The checkbox is written by this rule, not taken from the document, so raw HTML stays off. */
export class TaskListMarkdownRule implements MarkdownRule {
  install(converter: MarkdownIt): void {
    converter.core.ruler.push('dash_task_lists', (state) => {
      const { tokens } = state;
      const openLists: Token[] = [];
      tokens.forEach((item, index) => {
        if (listOpenings.has(item.type)) {
          openLists.push(item);
          return;
        }
        if (listClosings.has(item.type)) {
          openLists.pop();
          return;
        }
        const inline = tokens[index + 2];
        const text = inline?.children?.[0];
        if (
          item.type !== 'list_item_open' ||
          inline?.type !== 'inline' ||
          text?.type !== 'text'
        ) {
          return;
        }
        const marker = taskMarker.exec(text.content);
        if (marker === null) {
          return;
        }

        text.content = text.content.slice(marker[0].length);
        const checkbox = new state.Token('html_inline', '', 0);
        const checked = marker[1] === ' ' ? '' : ' checked';
        checkbox.content = `<input class="task-list-checkbox" type="checkbox" disabled${checked}> `;
        inline.children?.unshift(checkbox);

        item.attrJoin('class', 'task-list-item');
        const list = openLists.at(-1);
        if (list?.attrGet('class') !== 'contains-task-list') {
          list?.attrSet('class', 'contains-task-list');
        }
      });
    });
  }
}
