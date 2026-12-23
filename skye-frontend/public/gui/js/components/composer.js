/**
 * Screenshot-matched floating two-row composer card:
 * Top row: auto-growing borderless textarea.
 * Bottom row: '+' quick menu | compact model/provider pill ▾ | circular ↑ send / ■ stop.
 */
import { parseBuddyCommand } from '../../modules/buddy/commandHandler.js';
import { ICONS } from './icons.js';
import { createFileUploads } from '../../modules/fileUploads/index.js';
import { countTextLength, createTextFileFromContent, createTextLimitBar, shouldAutoConvertPaste } from '../../modules/fileUploads/textToFile.js';
import { createBusySplitSend, createQueueView } from '../../modules/queueUi/index.js';
import { createSkillsMenu } from '../../modules/skillsMenu/index.js';

const ORCHESTRATOR_MODES = [
  { value: 'auto', label: 'Auto mode', desc: 'Run actions automatically' },
  { value: 'default', label: 'Manual', desc: 'Ask before edits and tools' },
];

function permissionModePillLabel(mode) {
  switch (mode) {
    case 'auto': return 'Auto mode';
    case 'acceptEdits': return 'Accept edits';
    case 'plan': return 'Plan';
    case 'bypassPermissions': return 'Bypass';
    case 'dontAsk': return 'Don’t ask';
    default: return 'Manual';
  }
}

export function mountComposer(root, {
  onSend,
  onQueue,
  onStop,
  onPopQueue,
  onRemoveQueued,
  onPromoteQueued,
  onSendQueuedNow,
  onEditQueued,
  onInterruptAndSend,
  onChangePermissionMode,
  onOpenPlugins,
  onOpenAttachment,
}) {
  const inner = document.createElement('div');
  inner.className = 'composer-inner';

  const queueView = createQueueView({
    onSendNow: (id) => {
      if (onSendQueuedNow) onSendQueuedNow(id);
      else if (onPromoteQueued) onPromoteQueued(id);
    },
    onEditItem: (id) => {
      if (onEditQueued) onEditQueued(id, input.value);
      else if (onPopQueue) onPopQueue(input.value);
    },
    onRemoveItem: (id) => {
      if (onRemoveQueued) onRemoveQueued(id);
    },
  });
  const queueStrip = queueView.el;

  const box = document.createElement('div');
  box.className = 'composer-box';

  const input = document.createElement('textarea');
  input.className = 'composer-input';
  input.rows = 1;
  input.placeholder = 'Message Skye Agent…';
  input.setAttribute('aria-label', 'Message Skye Agent');

  const bar = document.createElement('div');
  bar.className = 'composer-bar';

  const left = document.createElement('div');
  left.className = 'composer-bar-left';
  const plusBtn = document.createElement('button');
  plusBtn.type = 'button';
  plusBtn.className = 'composer-plus';
  plusBtn.setAttribute('aria-label', 'Quick actions');
  plusBtn.setAttribute('aria-expanded', 'false');
  plusBtn.innerHTML = ICONS.plus;

  const pop = document.createElement('div');
  pop.className = 'composer-pop';
  pop.setAttribute('role', 'menu');
  pop.hidden = true;

  let skillsBadgeEl = null;
  const addPopItem = ({ icon, label, count = 0, showChevron = false, onClick }) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'composer-pop-item';
    b.setAttribute('role', 'menuitem');

    const leftGrp = document.createElement('span');
    leftGrp.className = 'composer-pop-left';
    const ic = document.createElement('span');
    ic.className = 'composer-pop-ic';
    ic.innerHTML = icon;
    const lbl = document.createElement('span');
    lbl.textContent = label;
    leftGrp.append(ic, lbl);

    const rightGrp = document.createElement('span');
    rightGrp.className = 'composer-pop-right';
    if (showChevron) {
      const badge = document.createElement('span');
      badge.className = 'composer-pop-badge';
      badge.textContent = String(count);
      badge.hidden = count <= 0;
      skillsBadgeEl = badge;
      const chev = document.createElement('span');
      chev.className = 'composer-pop-chev';
      chev.innerHTML = ICONS.chevRight;
      rightGrp.append(badge, chev);
    }

    b.append(leftGrp, rightGrp);
    b.addEventListener('click', () => {
      pop.hidden = true;
      plusBtn.setAttribute('aria-expanded', 'false');
      onClick();
    });
    pop.append(b);
  };

  addPopItem({
    icon: ICONS.skillsMenu,
    label: 'Skills',
    count: 0,
    showChevron: true,
    onClick: () => { if (onOpenPlugins) onOpenPlugins(); },
  });
  const popDivider = document.createElement('div');
  popDivider.className = 'composer-pop-divider';
  popDivider.setAttribute('role', 'separator');
  pop.append(popDivider);
  addPopItem({
    icon: ICONS.cameraMenu,
    label: 'Camera',
    onClick: () => uploads.openCamera(),
  });
  addPopItem({
    icon: ICONS.localFilesMenu,
    label: 'Local files',
    onClick: () => uploads.openPicker(),
  });

  plusBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = pop.hidden;
    modePop.hidden = true;
    modelPill.setAttribute('aria-expanded', 'false');
    pop.hidden = !open;
    plusBtn.setAttribute('aria-expanded', String(open));
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest || !e.target.closest('.composer-box')) {
      if (!pop.hidden) {
        pop.hidden = true;
        plusBtn.setAttribute('aria-expanded', 'false');
      }
      if (!modePop.hidden) {
        modePop.hidden = true;
        modelPill.setAttribute('aria-expanded', 'false');
      }
      if (typeof skillsMenu !== 'undefined' && skillsMenu.isOpen()) {
        skillsMenu.closeMenu();
      }
    }
  });

  left.append(plusBtn);

  const right = document.createElement('div');
  right.className = 'composer-bar-right';

  const modeWrap = document.createElement('div');
  modeWrap.className = 'composer-mode-wrap';

  const modelPill = document.createElement('button');
  modelPill.type = 'button';
  modelPill.className = 'composer-model-pill';
  modelPill.title = 'Switch orchestrator mode (Auto mode / Manual)';
  modelPill.setAttribute('aria-haspopup', 'menu');
  modelPill.setAttribute('aria-expanded', 'false');
  const modeDot = document.createElement('span');
  modeDot.className = 'composer-mode-dot';
  const modelLbl = document.createElement('span');
  modelLbl.textContent = 'Manual';
  const modelChev = document.createElement('span');
  modelChev.innerHTML = ICONS.chevDown;
  modelChev.style.display = 'inline-flex';
  modelPill.append(modeDot, modelLbl, modelChev);

  const modePop = document.createElement('div');
  modePop.className = 'composer-mode-pop';
  modePop.setAttribute('role', 'menu');
  modePop.hidden = true;

  let currentPermMode = 'default';

  const renderModeMenu = () => {
    modePop.innerHTML = '';
    for (const opt of ORCHESTRATOR_MODES) {
      const active = opt.value === 'auto'
        ? currentPermMode === 'auto'
        : currentPermMode !== 'auto';
      const itemBtn = document.createElement('button');
      itemBtn.type = 'button';
      itemBtn.className = `composer-mode-item${active ? ' active' : ''}`;
      itemBtn.setAttribute('role', 'menuitemradio');
      itemBtn.setAttribute('aria-checked', String(active));

      const meta = document.createElement('span');
      meta.className = 'composer-mode-meta';
      const title = document.createElement('span');
      title.className = 'composer-mode-title';
      title.textContent = opt.label;
      const desc = document.createElement('span');
      desc.className = 'composer-mode-desc';
      desc.textContent = opt.desc;
      meta.append(title, desc);

      const check = document.createElement('span');
      check.className = 'composer-mode-check';
      check.textContent = active ? '✓' : '';

      itemBtn.append(meta, check);
      itemBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        modePop.hidden = true;
        modelPill.setAttribute('aria-expanded', 'false');
        currentPermMode = opt.value;
        syncModePill();
        if (onChangePermissionMode) onChangePermissionMode(opt.value);
      });
      modePop.append(itemBtn);
    }
  };

  const syncModePill = () => {
    const isAuto = currentPermMode === 'auto';
    modelPill.classList.toggle('is-auto', isAuto);
    modelLbl.textContent = permissionModePillLabel(currentPermMode);
    renderModeMenu();
  };

  modelPill.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = modePop.hidden;
    pop.hidden = true;
    plusBtn.setAttribute('aria-expanded', 'false');
    modePop.hidden = !open;
    modelPill.setAttribute('aria-expanded', String(open));
    if (open) renderModeMenu();
  });

  modeWrap.append(modelPill, modePop);
  syncModePill();

  const stopInlineBtn = document.createElement('button');
  stopInlineBtn.type = 'button';
  stopInlineBtn.className = 'composer-stop-inline';
  stopInlineBtn.setAttribute('aria-label', 'Stop generation');
  stopInlineBtn.title = 'Stop current task';
  stopInlineBtn.innerHTML = ICONS.stop;
  stopInlineBtn.hidden = true;
  stopInlineBtn.addEventListener('click', () => onStop());

  const sendBtn = document.createElement('button');
  sendBtn.type = 'button';
  sendBtn.className = 'composer-send';
  sendBtn.setAttribute('aria-label', 'Send message');
  sendBtn.innerHTML = ICONS.arrowUp;

  const uploads = createFileUploads({
    dropTarget: box,
    onChange: () => syncSendVisual(),
    onOpenFile: onOpenAttachment,
  });

  const skillsMenu = createSkillsMenu({
    inputEl: input,
    onChange: () => autoResize(),
    onOpenPlugins: () => { if (onOpenPlugins) onOpenPlugins(); },
  });
  void skillsMenu.refreshSkills();

  const chipRowWrap = document.createElement('div');
  chipRowWrap.className = 'composer-chips-stack';
  chipRowWrap.append(skillsMenu.chipStripEl, uploads.chipStripEl);

  const interruptAndSendFromComposer = () => {
    const text = input.value.trim();
    if (countTextLength(text).exceeded) {
      convertTextToFile(text, {
        clearInput: true,
        reason: `Long text (${text.length.toLocaleString()} chars) converted to file — review or tap Send.`,
      });
      return;
    }
    if (uploads.hasUploading()) return;
    const attachments = uploads.hasReady() ? uploads.takeReadyAttachments() : [];
    const chosenSkills = skillsMenu.hasSkills() ? skillsMenu.takeSkills() : [];
    if (!text && attachments.length === 0 && chosenSkills.length === 0) return;
    input.value = '';
    autoResize();
    if (onInterruptAndSend) onInterruptAndSend(text, attachments, chosenSkills);
    else {
      if (onStop) onStop();
      onSend(text, attachments, chosenSkills);
    }
  };

  const splitSend = createBusySplitSend({
    onQueue: () => submit(),
    onInterruptAndSend: interruptAndSendFromComposer,
  });

  right.append(modeWrap, stopInlineBtn, sendBtn, splitSend.el);
  bar.append(left, right);
  const convertTextToFile = (textToConvert, { clearInput = true, reason = '' } = {}) => {
    const content = String(textToConvert || '');
    if (!content.trim()) return false;
    if (!uploads.canAddMore()) {
      textLimitBar.showNotice('Max 10 files attached — remove one before converting text.', 5000);
      return false;
    }
    const file = createTextFileFromContent(content, { existingNames: uploads.getNames() });
    uploads.addFiles([file]);
    if (clearInput) {
      input.value = '';
      autoResize();
    } else {
      syncSendVisual();
    }
    const count = content.length.toLocaleString();
    textLimitBar.showNotice(reason || `Converted ${count} chars to ${file.name}`);
    return true;
  };

  const textLimitBar = createTextLimitBar({
    onConvert: () => convertTextToFile(input.value),
  });

  box.append(skillsMenu.menuEl, chipRowWrap, uploads.errorEl, input, textLimitBar.el, bar, pop, uploads.fileInputEl, uploads.cameraInputEl);

  // Manus-style plan strip attached to the composer: spinner + current activeForm,
  // click expands the full task list (content fields, checkbox states)
  const planStrip = document.createElement('div');
  planStrip.className = 'plan-strip';
  const planHead = document.createElement('button');
  planHead.type = 'button';
  planHead.className = 'plan-strip-head';
  planHead.setAttribute('aria-expanded', 'false');
  const planIcon = document.createElement('span');
  planIcon.className = 'plan-strip-icon';
  planIcon.innerHTML = ICONS.planList;
  const planForm = document.createElement('span');
  planForm.className = 'plan-strip-form';
  const planSpin = document.createElement('span');
  planSpin.className = 'plan-spin';
  planSpin.hidden = true;
  planHead.append(planIcon, planForm, planSpin);
  const planBody = document.createElement('div');
  planBody.className = 'plan-strip-body';
  planHead.addEventListener('click', () => {
    const open = planStrip.classList.toggle('open');
    planHead.setAttribute('aria-expanded', String(open));
  });
  planStrip.append(planHead, planBody);

  // One unified card: plan row stacks flush on top of the input box (shared edges)
  const stack = document.createElement('div');
  stack.className = 'composer-stack';

  const renderPlanStrip = (planBlock) => {
    let todos = null;
    if (planBlock) {
      todos = planBlock.input && Array.isArray(planBlock.input.todos) ? planBlock.input.todos : null;
      if (!todos && planBlock.inputRaw) {
        try {
          const parsed = JSON.parse(planBlock.inputRaw);
          if (parsed && Array.isArray(parsed.todos)) todos = parsed.todos;
        } catch {
          // partial JSON while streaming
        }
      }
    }
    if (!todos || !todos.length) {
      planStrip.classList.remove('active');
      stack.classList.remove('has-plan');
      planForm.textContent = '';
      planForm.classList.remove('is-done');
      planSpin.hidden = true;
      planBody.innerHTML = '';
      return;
    }
    planStrip.classList.add('active');
    stack.classList.add('has-plan');
    planForm.classList.remove('is-done');
    const active = todos.find((t) => t && t.status === 'in_progress');
    const pending = todos.find((t) => t && t.status === 'pending');
    const allDone = todos.every((t) => t && t.status === 'completed');
    if (active) {
      planForm.textContent = String(active.activeForm || active.content || '');
      planSpin.hidden = false;
    } else if (pending) {
      planForm.textContent = String(pending.activeForm || pending.content || '');
      planSpin.hidden = true;
    } else if (allDone) {
      planForm.textContent = 'Task complete';
      planForm.classList.add('is-done');
      planSpin.hidden = true;
    }
    planBody.innerHTML = '';
    const list = document.createElement('ul');
    list.className = 'todo-list';
    for (const t of todos) {
      if (!t || typeof t !== 'object') continue;
      const li = document.createElement('li');
      const st = ['completed', 'in_progress', 'pending'].includes(t.status) ? t.status : 'pending';
      li.className = `todo-item ${st}`;
      const box = document.createElement('span');
      box.className = 'todo-box';
      if (st === 'completed') {
        box.innerHTML = '<svg viewBox="0 0 10 10" width="9" height="9" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 5.2l2 2 4-4.4" /></svg>';
      }
      const text = document.createElement('span');
      text.className = 'todo-text';
      text.textContent = String(t.content || '');
      li.append(box, text);
      list.append(li);
    }
    planBody.append(list);
  };

  stack.append(planStrip, box);
  inner.append(queueStrip, stack);
  root.innerHTML = '';
  root.append(inner);

  let isBusy = false;
  let isLive = false;
  let queuedItems = [];
  const renderQueue = () => queueView.render(queuedItems);

  const syncSendVisual = () => {
    const hasText = Boolean(input.value.trim());
    const hasReadyAtt = uploads.hasReady();
    const hasSkillChips = skillsMenu.hasSkills();
    const isUploading = uploads.hasUploading();
    const hasContent = hasText || hasReadyAtt || hasSkillChips;
    if (isBusy && !hasContent) {
      stopInlineBtn.hidden = true;
      sendBtn.hidden = false;
      splitSend.setState({ visible: false, disabled: false });
      sendBtn.className = 'composer-send stop';
      sendBtn.setAttribute('aria-label', 'Stop generation');
      sendBtn.title = 'Stop current task';
      sendBtn.innerHTML = ICONS.stop;
      sendBtn.disabled = false;
    } else if (isBusy && hasContent) {
      // Typing while running: hide separate Stop button — split pill [ ↑ | ▾ ] handles both Queue & Interrupt & send
      stopInlineBtn.hidden = true;
      sendBtn.hidden = true;
      splitSend.setState({ visible: true, disabled: isUploading });
    } else {
      stopInlineBtn.hidden = true;
      sendBtn.hidden = false;
      splitSend.setState({ visible: false, disabled: false });
      sendBtn.className = `composer-send${hasContent && isLive && !isUploading ? ' ready' : ''}`;
      sendBtn.setAttribute('aria-label', isUploading ? 'Uploading files…' : 'Send message');
      sendBtn.title = isUploading ? 'Wait for uploads to finish' : 'Send message';
      sendBtn.innerHTML = ICONS.arrowUp;
      sendBtn.disabled = !isLive || isUploading;
    }
    const hasFiles = uploads.getCount() > 0;
    const textInfo = typeof textLimitBar !== 'undefined' ? textLimitBar.update(input.value) : { exceeded: false };
    if (textInfo.exceeded && !isBusy) {
      sendBtn.className = 'composer-send';
      sendBtn.title = 'Click to convert long text to file';
    }
    input.placeholder = isBusy
      ? 'Queue next message…'
      : (hasFiles ? 'Tell Skye what to do with the file' : 'Message Skye Agent…');
  };

  const autoResize = () => {
    input.style.height = 'auto';
    input.style.height = `${Math.min(170, input.scrollHeight)}px`;
    syncSendVisual();
  };

  const submit = () => {
    const text = input.value.trim();
    if (text && parseBuddyCommand(text) && !uploads.hasReady() && !skillsMenu.hasSkills()) {
      input.value = '';
      autoResize();
      return;
    }
    if (countTextLength(text).exceeded) {
      convertTextToFile(text, {
        clearInput: true,
        reason: `Long text (${text.length.toLocaleString()} chars) converted to file — review or tap Send.`,
      });
      return;
    }
    if (isBusy) {
      if (!text && !uploads.hasReady() && !skillsMenu.hasSkills()) {
        onStop();
        return;
      }
      if (uploads.hasUploading()) return;
      const attachments = uploads.hasReady() ? uploads.takeReadyAttachments() : [];
      const chosenSkills = skillsMenu.hasSkills() ? skillsMenu.takeSkills() : [];
      input.value = '';
      autoResize();
      if (onQueue) onQueue(text, attachments, chosenSkills);
      else onSend(text, attachments, chosenSkills);
      return;
    }
    if (uploads.hasUploading()) return;
    const attachments = uploads.hasReady() ? uploads.takeReadyAttachments() : [];
    const chosenSkills = skillsMenu.hasSkills() ? skillsMenu.takeSkills() : [];
    if (!text && attachments.length === 0 && chosenSkills.length === 0) return;
    input.value = '';
    autoResize();
    onSend(text, attachments, chosenSkills);
  };

  input.addEventListener('input', () => {
    autoResize();
    skillsMenu.handleInput();
  });
  input.addEventListener('paste', (e) => {
    const decision = shouldAutoConvertPaste(e.clipboardData, input.value, {
      selectionStart: input.selectionStart,
      selectionEnd: input.selectionEnd,
    });
    if (!decision.convert) return;
    e.preventDefault();
    convertTextToFile(decision.textToConvert, { clearInput: !decision.keepInput });
  });
  input.addEventListener('keydown', (e) => {
    if (skillsMenu.handleKeyDown(e)) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
      return;
    }
    // Mirrors Skye Agent REPL: ArrowUp at start of empty input pops queued messages for editing.
    if (e.key === 'ArrowUp' && !input.value && queuedItems.length > 0 && onPopQueue) {
      e.preventDefault();
      onPopQueue('');
    }
  });
  sendBtn.addEventListener('click', submit);

  return {
    focus: () => input.focus(),
    getValue: () => input.value,
    setValue: (text) => {
      input.value = text;
      autoResize();
      input.focus();
    },
    restoreAttachments: (list) => uploads.restoreAttachments(list),
    restoreSkills: (list) => skillsMenu.restoreSkills(list),
    refreshSkills: () => skillsMenu.refreshSkills(),
    clearAttachments: (opts) => uploads.clear(opts),
    setSkillsCount: (n) => {
      if (!skillsBadgeEl) return;
      const num = Number(n) || 0;
      skillsBadgeEl.textContent = String(num);
      skillsBadgeEl.hidden = num <= 0;
    },
    setQueue: (items) => {
      queuedItems = Array.isArray(items) ? items : [];
      renderQueue();
    },
    update(state, planBlock) {
      renderPlanStrip(planBlock || null);
      isBusy = Boolean(state.busy);
      isLive = state.connection === 'live';
      const nextMode = state.session?.permissionMode || 'default';
      if (nextMode !== currentPermMode) {
        currentPermMode = nextMode;
        syncModePill();
      }
      syncSendVisual();
    },
  };
}
