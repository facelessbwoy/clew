/**
 * Client-side priority FIFO message queue mirroring skye-backend/src/utils/messageQueueManager.ts
 * and cli/print.ts's drainCommandQueue() batching semantics.
 *
 * Priority order: 'now' (0) > 'next' (1, default for user prompts) > 'later' (2).
 * Within the same priority level, items are dequeued FIFO.
 */
const PRIORITY_ORDER = {
  now: 0,
  next: 1,
  later: 2,
};

let seq = 1;

/** Restored entries carry ids from a previous page life — keep the counter
 * above them so freshly queued messages never collide with a restored id. */
function entryId(command) {
  if (command?.id) {
    const m = /_(\d+)$/.exec(command.id);
    if (m && Number(m[1]) >= seq) seq = Number(m[1]) + 1;
    return command.id;
  }
  return `q_${seq++}`;
}

export function isQueuedItemEditable(item) {
  return Boolean(item) && item.mode !== 'task-notification' && !item.isMeta;
}

export function isQueuedItemVisible(item) {
  if (!item) return false;
  if (item.origin?.kind === 'channel') return true;
  return isQueuedItemEditable(item);
}

function canBatchWith(head, next) {
  if (!head || !next) return false;
  if (head.mode !== 'prompt' || next.mode !== 'prompt') return false;
  if (head.isMeta || next.isMeta) return false;
  return (head.workload || '') === (next.workload || '');
}

export function createMessageQueue() {
  let queue = [];
  let snapshot = Object.freeze([]);
  const listeners = new Set();

  const notify = () => {
    snapshot = Object.freeze([...queue]);
    for (const fn of listeners) fn(snapshot);
  };

  const findBestIndex = (filter) => {
    let bestIdx = -1;
    let bestPriority = Infinity;
    for (let i = 0; i < queue.length; i += 1) {
      const cmd = queue[i];
      if (filter && !filter(cmd)) continue;
      const p = PRIORITY_ORDER[cmd.priority ?? 'next'] ?? 1;
      if (p < bestPriority) {
        bestIdx = i;
        bestPriority = p;
      }
    }
    return bestIdx;
  };

  return {
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    getSnapshot: () => snapshot,
    getAll: () => [...queue],
    size: () => queue.length,
    hasItems: () => queue.length > 0,

    enqueue(command) {
      const value = typeof command === 'string' ? command : String(command?.value ?? '');
      const attachments = Array.isArray(command?.attachments) ? command.attachments : [];
      const skills = Array.isArray(command?.skills) ? command.skills : [];
      if (!value.trim() && attachments.length === 0 && skills.length === 0) return null;
      const entry = {
        id: entryId(command),
        value,
        attachments,
        skills,
        mode: command?.mode || 'prompt',
        priority: command?.priority || 'next',
        isMeta: Boolean(command?.isMeta),
        origin: command?.origin || null,
        workload: command?.workload || '',
        createdAt: Date.now(),
      };
      queue.push(entry);
      notify();
      return entry;
    },

    peek(filter) {
      const idx = findBestIndex(filter);
      return idx >= 0 ? queue[idx] : undefined;
    },

    dequeue(filter) {
      const idx = findBestIndex(filter);
      if (idx < 0) return undefined;
      const [item] = queue.splice(idx, 1);
      notify();
      return item;
    },

    enqueueFront(command) {
      const value = typeof command === 'string' ? command : String(command?.value ?? '');
      const attachments = Array.isArray(command?.attachments) ? command.attachments : [];
      const skills = Array.isArray(command?.skills) ? command.skills : [];
      if (!value.trim() && attachments.length === 0 && skills.length === 0) return null;
      const entry = {
        id: entryId(command),
        value,
        attachments,
        skills,
        mode: command?.mode || 'prompt',
        priority: command?.priority || 'now',
        isMeta: Boolean(command?.isMeta),
        origin: command?.origin || null,
        workload: command?.workload || '',
        createdAt: Date.now(),
      };
      queue.unshift(entry);
      notify();
      return entry;
    },

    /**
     * Kept for compatibility; the GUI dispatches strictly one item per turn via dequeue()
     * so multiple queued user messages are never merged into one message body.
     */
    drainBatch(filter) {
      const head = this.dequeue(filter);
      if (!head) return null;
      const batch = [head];
      if (head.mode === 'prompt') {
        while (canBatchWith(head, this.peek(filter))) {
          const next = this.dequeue(filter);
          if (!next) break;
          batch.push(next);
        }
      }
      const combinedText = batch.length === 1
        ? batch[0].value
        : batch.map((c) => c.value).filter((s) => Boolean(s && s.trim())).join('\n\n');
      const attachments = batch.flatMap((c) => (Array.isArray(c.attachments) ? c.attachments : [])).slice(0, 10);
      const seenSkills = new Set();
      const skills = [];
      for (const c of batch) {
        for (const sk of (Array.isArray(c.skills) ? c.skills : [])) {
          const k = String(sk?.name || '').toLowerCase();
          if (!k || seenSkills.has(k)) continue;
          seenSkills.add(k);
          skills.push(sk);
        }
      }
      return { batch, combinedText, attachments, skills };
    },

    /**
     * Mirrors messageQueueManager.ts:popAllEditable() — pulls all editable queued
     * items back into the composer input joined by `\n`, leaving non-editable items queued.
     */
    popAllEditable(currentInput = '') {
      if (queue.length === 0) return null;
      const editable = [];
      const remaining = [];
      for (const cmd of queue) {
        if (isQueuedItemEditable(cmd)) editable.push(cmd);
        else remaining.push(cmd);
      }
      if (editable.length === 0) return null;
      queue = remaining;
      notify();
      const texts = editable.map((c) => c.value);
      const joined = [...texts, currentInput].filter((s) => Boolean(s && s.trim())).join('\n');
      const attachments = editable.flatMap((c) => (Array.isArray(c.attachments) ? c.attachments : [])).slice(0, 10);
      const seenSkills = new Set();
      const skills = [];
      for (const c of editable) {
        for (const sk of (Array.isArray(c.skills) ? c.skills : [])) {
          const k = String(sk?.name || '').toLowerCase();
          if (!k || seenSkills.has(k)) continue;
          seenSkills.add(k);
          skills.push(sk);
        }
      }
      return { text: joined, attachments, skills, count: editable.length, items: editable };
    },

    removeById(id) {
      const idx = queue.findIndex((c) => c.id === id);
      if (idx < 0) return null;
      const [removed] = queue.splice(idx, 1);
      notify();
      return removed;
    },

    promoteToNow(id) {
      const idx = queue.findIndex((c) => c.id === id);
      if (idx < 0) return null;
      const [item] = queue.splice(idx, 1);
      item.priority = 'now';
      queue.unshift(item);
      notify();
      return item;
    },

    clear() {
      if (queue.length === 0) return;
      queue = [];
      notify();
    },
  };
}
