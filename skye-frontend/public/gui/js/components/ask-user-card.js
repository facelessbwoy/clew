/**
 * Interactive UI for Skye Agent's `AskUserQuestion` tool (`can_use_tool` protocol).
 * Built strictly from the tool's real schema in skye-backend/src/tools/AskUserQuestionTool/:
 * - 1–4 questions with short `header` chips, progress tabs, and Prev/Next/Submit flow
 * - Single-select (radio) or multiSelect (checkbox, comma-separated answers)
 * - Automatic "Other" free-text option per question (never duplicated from schema)
 * - Optional option `preview` mockup box and per-question `annotations[q].notes`
 * - Preserves in-progress drafts across streaming updates until submitted or skipped
 */
const askDrafts = new Map(); // requestId -> { activeIdx, selections: {}, otherOn: {}, otherText: {}, noteOpen: {}, notes: {} }

function getDraft(reqId) {
  let d = askDrafts.get(reqId);
  if (!d) {
    d = {
      activeIdx: 0,
      selections: {}, // qText -> string[]
      otherOn: {},    // qText -> boolean
      otherText: {},  // qText -> string
      noteOpen: {},   // qText -> boolean
      notes: {},      // qText -> string
    };
    askDrafts.set(reqId, d);
  }
  return d;
}

export function buildAskAnswers(questions, draft) {
  const answers = {};
  const annotations = {};
  let hasAnnotations = false;

  for (const q of questions) {
    const qText = q.question;
    const picked = Array.isArray(draft.selections[qText]) ? draft.selections[qText].slice() : [];
    const custom = draft.otherOn[qText] ? String(draft.otherText[qText] || '').trim() : '';

    if (q.multiSelect) {
      if (custom) picked.push(custom);
      if (picked.length > 0) answers[qText] = picked.join(', ');
    } else if (custom) {
      answers[qText] = custom;
    } else if (picked.length > 0) {
      answers[qText] = picked[0];
    }

    const chosenOpt = !q.multiSelect && !custom && picked.length === 1
      ? (q.options || []).find((o) => o.label === picked[0])
      : null;
    const preview = chosenOpt && chosenOpt.preview ? String(chosenOpt.preview) : '';
    const note = String(draft.notes[qText] || '').trim();
    if (preview || note) {
      annotations[qText] = {};
      if (preview) annotations[qText].preview = preview;
      if (note) annotations[qText].notes = note;
      hasAnnotations = true;
    }
  }

  return { answers, annotations: hasAnnotations ? annotations : undefined };
}

function isAnswered(q, draft) {
  const picked = draft.selections[q.question] || [];
  const custom = draft.otherOn[q.question] ? String(draft.otherText[q.question] || '').trim() : '';
  return picked.length > 0 || Boolean(custom);
}

export function renderAskUserCard(item, onDecision) {
  const questions = Array.isArray(item.input?.questions) ? item.input.questions : [];
  const draft = getDraft(item.requestId);
  if (draft.activeIdx >= questions.length) draft.activeIdx = 0;

  const card = document.createElement('div');
  card.className = 'ask-card';

  const paint = () => {
    card.innerHTML = '';
    if (questions.length === 0) return;

    const top = document.createElement('div');
    top.className = 'ask-top';
    const badge = document.createElement('span');
    badge.className = 'ask-badge';
    badge.textContent = questions.length > 1
      ? `Question ${draft.activeIdx + 1} of ${questions.length}`
      : 'Question';
    top.append(badge);

    if (questions.length > 1) {
      const tabs = document.createElement('div');
      tabs.className = 'ask-tabs';
      questions.forEach((qItem, idx) => {
        const tab = document.createElement('button');
        tab.type = 'button';
        const done = isAnswered(qItem, draft);
        tab.className = `ask-tab${idx === draft.activeIdx ? ' active' : ''}${done ? ' answered' : ''}`;
        tab.textContent = `${done ? '✓ ' : ''}${qItem.header || `Q${idx + 1}`}`;
        tab.addEventListener('click', () => {
          draft.activeIdx = idx;
          paint();
        });
        tabs.append(tab);
      });
      top.append(tabs);
    }
    card.append(top);

    const q = questions[draft.activeIdx];
    const qText = q.question;
    const isMulti = Boolean(q.multiSelect);
    const pickedList = Array.isArray(draft.selections[qText]) ? draft.selections[qText] : [];

    const headRow = document.createElement('div');
    headRow.className = 'ask-q-head';
    if (q.header && questions.length === 1) {
      const chip = document.createElement('span');
      chip.className = 'ask-chip';
      chip.textContent = q.header;
      headRow.append(chip);
    }
    if (isMulti) {
      const hint = document.createElement('span');
      hint.className = 'ask-hint';
      hint.textContent = 'Select all that apply';
      headRow.append(hint);
    }
    if (headRow.children.length > 0) card.append(headRow);

    const title = document.createElement('div');
    title.className = 'ask-question';
    title.textContent = qText;
    card.append(title);

    const opts = Array.isArray(q.options) ? q.options : [];
    const hasPreviews = opts.some((o) => Boolean(o.preview));
    const optGrid = document.createElement('div');
    optGrid.className = `ask-options${!hasPreviews && opts.length >= 2 && opts.length <= 4 ? ' cols-2' : ''}`;

    let activePreview = '';

    for (const opt of opts) {
      const selected = pickedList.includes(opt.label) && !(draft.otherOn[qText] && !isMulti);
      if (selected && opt.preview) activePreview = opt.preview;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `ask-opt${selected ? ' selected' : ''}`;
      btn.setAttribute('aria-pressed', String(selected));

      const mark = document.createElement('span');
      mark.className = `ask-mark${isMulti ? ' is-check' : ''}`;
      mark.textContent = selected ? (isMulti ? '✓' : '●') : '';

      const copy = document.createElement('span');
      copy.className = 'ask-opt-copy';
      const lbl = document.createElement('span');
      lbl.className = 'ask-opt-label';
      lbl.textContent = opt.label;
      copy.append(lbl);
      if (opt.description) {
        const desc = document.createElement('span');
        desc.className = 'ask-opt-desc';
        desc.textContent = opt.description;
        copy.append(desc);
      }

      btn.append(mark, copy);
      btn.addEventListener('click', () => {
        if (isMulti) {
          const cur = new Set(Array.isArray(draft.selections[qText]) ? draft.selections[qText] : []);
          if (cur.has(opt.label)) cur.delete(opt.label);
          else cur.add(opt.label);
          draft.selections[qText] = [...cur];
        } else {
          draft.selections[qText] = [opt.label];
          draft.otherOn[qText] = false;
        }
        paint();
      });
      optGrid.append(btn);
    }

    // Automatic "Other" free-text choice per AskUserQuestionTool contract
    const otherActive = Boolean(draft.otherOn[qText]);
    const otherBtn = document.createElement('button');
    otherBtn.type = 'button';
    otherBtn.className = `ask-opt ask-other-toggle${otherActive ? ' selected' : ''}`;
    otherBtn.setAttribute('aria-pressed', String(otherActive));
    const oMark = document.createElement('span');
    oMark.className = `ask-mark${isMulti ? ' is-check' : ''}`;
    oMark.textContent = otherActive ? (isMulti ? '✓' : '●') : '';
    const oCopy = document.createElement('span');
    oCopy.className = 'ask-opt-copy';
    const oLbl = document.createElement('span');
    oLbl.className = 'ask-opt-label';
    oLbl.textContent = 'Other';
    const oDesc = document.createElement('span');
    oDesc.className = 'ask-opt-desc';
    oDesc.textContent = 'Write a custom answer';
    oCopy.append(oLbl, oDesc);
    otherBtn.append(oMark, oCopy);
    otherBtn.addEventListener('click', () => {
      draft.otherOn[qText] = !draft.otherOn[qText];
      if (!isMulti && draft.otherOn[qText]) draft.selections[qText] = [];
      paint();
    });
    optGrid.append(otherBtn);
    card.append(optGrid);

    if (otherActive) {
      const otherInput = document.createElement('input');
      otherInput.type = 'text';
      otherInput.className = 'ask-input';
      otherInput.placeholder = 'Type your answer…';
      otherInput.value = draft.otherText[qText] || '';
      otherInput.addEventListener('input', () => {
        draft.otherText[qText] = otherInput.value;
        syncSubmit();
      });
      card.append(otherInput);
    }

    if (activePreview) {
      const prevWrap = document.createElement('div');
      prevWrap.className = 'ask-preview';
      const prevHead = document.createElement('div');
      prevHead.className = 'ask-preview-head';
      prevHead.textContent = 'Preview';
      const prevPre = document.createElement('pre');
      prevPre.className = 'tool-pre';
      prevPre.textContent = activePreview;
      prevWrap.append(prevHead, prevPre);
      card.append(prevWrap);
    }

    // Optional per-question note -> annotations[q].notes
    const noteToggle = document.createElement('button');
    noteToggle.type = 'button';
    noteToggle.className = 'perm-link-btn';
    noteToggle.textContent = draft.noteOpen[qText] ? 'Hide note' : 'Add note…';
    const noteInput = document.createElement('input');
    noteInput.type = 'text';
    noteInput.className = 'ask-input';
    noteInput.placeholder = 'Optional note for Skye…';
    noteInput.hidden = !draft.noteOpen[qText];
    noteInput.value = draft.notes[qText] || '';
    noteInput.addEventListener('input', () => { draft.notes[qText] = noteInput.value; });
    noteToggle.addEventListener('click', () => {
      draft.noteOpen[qText] = !draft.noteOpen[qText];
      noteInput.hidden = !draft.noteOpen[qText];
      noteToggle.textContent = draft.noteOpen[qText] ? 'Hide note' : 'Add note…';
      if (draft.noteOpen[qText]) noteInput.focus();
    });
    card.append(noteToggle, noteInput);

    // Footer actions: Skip / Prev / Next / Submit
    const actions = document.createElement('div');
    actions.className = 'ask-actions';

    const skipBtn = document.createElement('button');
    skipBtn.type = 'button';
    skipBtn.className = 'perm-link-btn';
    skipBtn.textContent = 'Skip';
    skipBtn.addEventListener('click', () => {
      askDrafts.delete(item.requestId);
      onDecision(item, {
        behavior: 'deny',
        message: 'User skipped AskUserQuestion in GUI.',
        toolUseID: item.toolUseId || undefined,
        decisionClassification: 'user_reject',
      });
    });

    const navRight = document.createElement('div');
    navRight.className = 'ask-nav-right';

    if (draft.activeIdx > 0) {
      const prevBtn = document.createElement('button');
      prevBtn.type = 'button';
      prevBtn.className = 'ask-nav-btn secondary';
      prevBtn.textContent = 'Back';
      prevBtn.addEventListener('click', () => {
        draft.activeIdx -= 1;
        paint();
      });
      navRight.append(prevBtn);
    }

    const isLast = draft.activeIdx === questions.length - 1;
    const submitBtn = document.createElement('button');
    submitBtn.type = 'button';
    submitBtn.className = 'ask-nav-btn primary';
    submitBtn.textContent = isLast ? 'Submit' : 'Next';

    const syncSubmit = () => {
      const ready = isLast
        ? questions.every((qi) => isAnswered(qi, draft))
        : isAnswered(q, draft);
      submitBtn.disabled = !ready;
    };
    syncSubmit();

    submitBtn.addEventListener('click', () => {
      if (!isLast) {
        draft.activeIdx += 1;
        paint();
        return;
      }
      const { answers, annotations } = buildAskAnswers(questions, draft);
      askDrafts.delete(item.requestId);
      const updatedInput = { ...(item.input || {}), questions, answers };
      if (annotations) updatedInput.annotations = annotations;
      onDecision(item, {
        behavior: 'allow',
        updatedInput,
        toolUseID: item.toolUseId || undefined,
        decisionClassification: 'user_temporary',
      });
    });

    navRight.append(submitBtn);
    actions.append(skipBtn, navRight);
    card.append(actions);
  };

  paint();
  return card;
}
