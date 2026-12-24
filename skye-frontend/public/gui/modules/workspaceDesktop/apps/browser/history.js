/**
 * Pure back/forward navigation stack for helpers/miniBrowser/.
 */
export function createHistory() {
  let stack = [];
  let cursor = -1;

  return {
    push(entry) {
      if (!entry) return null;
      if (cursor >= 0 && stack[cursor]?.raw === entry.raw && stack[cursor]?.url === entry.url) {
        return stack[cursor];
      }
      stack = stack.slice(0, cursor + 1);
      stack.push(entry);
      cursor = stack.length - 1;
      return entry;
    },
    back() {
      if (cursor <= 0) return null;
      cursor -= 1;
      return stack[cursor];
    },
    forward() {
      if (cursor < 0 || cursor >= stack.length - 1) return null;
      cursor += 1;
      return stack[cursor];
    },
    current: () => (cursor >= 0 ? stack[cursor] : null),
    canBack: () => cursor > 0,
    canForward: () => cursor >= 0 && cursor < stack.length - 1,
    reset() {
      stack = [];
      cursor = -1;
    },
  };
}
