/**
 * Screenshot-matched floating two-row composer card:
 * Top row: auto-growing borderless textarea.
 * Bottom row: '+' quick menu | compact model/provider pill ▾ | circular ↑ send / ■ stop.
 */
import { createBuddyBadge } from './buddy-badge.js';
import { isBuddyTriggerText, parseBuddyCommand } from '../../modules/buddy/commandHandler.js';
import { ICONS } from './icons.js';
import { createFileUploads } from '../../modules/fileUploads/index.js';
import { countTextLength, createTextFileFromContent, createTextLimitBar, shouldAutoConvertPaste } from '../../modules/fileUploads/textToFile.js';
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
  onChangePermissionMode,
  onOpenPlugins,
  onOpenAttachment,
}) {
  const inner = document.createElement('div');
  inner.className = 'composer-inner';

  const strip = document.createElement('div');
  strip.className = 'buddy-strip';
  const buddy = createBuddyBadge();
  strip.append(buddy.el);

  const queueStrip = document.createElement('div');
  queueStrip.className = 'queue-strip';
  queueStrip.setAttribute('aria-label', 'Queued messages');
  queueStrip.hidden = true;

  const box = document.createElement('div');
  box.className = 'composer-box';

  const input = document.createElement('textarea');
  input.className = 'composer-input';
  input.rows = 1;
  input.placeholder = 'Message Claude Code…';
  input.setAttribute('aria-label', 'Message Claude Code');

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

  right.append(modeWrap, stopInlineBtn, sendBtn);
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

  inner.append(strip, queueStrip, box);
  root.innerHTML = '';
  root.append(inner);

  let isBusy = false;
  let isLive = false;
  let queuedItems = [];
  let queueViewMode = 'collapsed'; // 'collapsed' (1 line + +N) | 'preview' (3 lines + +M more) | 'all'

  const makeXSvg = () => '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>';

  const renderQueue = () => {
    const visible = queuedItems.filter((it) => it && (it.origin?.kind === 'channel' || (it.mode !== 'task-notification' && !it.isMeta)));
    if (visible.length === 0) {
      queueViewMode = 'collapsed';
      queueStrip.hidden = true;
      queueStrip.innerHTML = '';
      return;
    }
    if (visible.length === 1) queueViewMode = 'collapsed';
    queueStrip.hidden = false;
    queueStrip.innerHTML = '';

    const cap = queueViewMode === 'collapsed'
      ? 1
      : (queueViewMode === 'preview' ? 3 : visible.length);
    const shown = visible.slice(0, cap);
    const remaining = visible.length - shown.length;

    shown.forEach((item, idx) => {
      const row = document.createElement('div');
      row.className = `queue-ghost-row${item.priority === 'now' ? ' priority-now' : ''}`;

      const chev = document.createElement('span');
      chev.className = 'queue-ghost-chev';
      chev.textContent = '›';

      const text = document.createElement('span');
      text.className = 'queue-ghost-text';
      const attCount = Array.isArray(item.attachments) ? item.attachments.length : 0;
      const attPrefix = attCount > 0 ? `[${attCount} file${attCount === 1 ? '' : 's'}] ` : '';
      const skPrefix = Array.isArray(item.skills) && item.skills.length > 0
        ? `${item.skills.map((s) => `/${s.name}`).join(' ')} `
        : '';
      const displayVal = `${skPrefix}${attPrefix}${item.value || ''}`.trim();
      text.textContent = displayVal;
      text.title = displayVal;

      const actions = document.createElement('div');
      actions.className = 'queue-ghost-actions';

      if (idx === 0) {
        if (queueViewMode === 'collapsed' && remaining > 0) {
          const morePill = document.createElement('button');
          morePill.type = 'button';
          morePill.className = 'queue-ghost-more';
          morePill.textContent = `+${remaining}`;
          morePill.title = `Show ${remaining} more queued message${remaining === 1 ? '' : 's'}`;
          morePill.setAttribute('aria-label', `Expand ${remaining} more queued messages`);
          morePill.addEventListener('click', () => {
            queueViewMode = visible.length > 3 ? 'preview' : 'all';
            renderQueue();
          });
          actions.append(morePill);
        }

        if (onPopQueue) {
          const editBtn = document.createElement('button');
          editBtn.type = 'button';
          editBtn.className = 'queue-ghost-edit';
          editBtn.textContent = '↑ edit';
          editBtn.title = 'Pull queued messages back into composer';
          editBtn.setAttribute('aria-label', 'Edit queued messages');
          editBtn.addEventListener('click', () => onPopQueue(input.value));
          actions.append(editBtn);
        }
      }

      if (onRemoveQueued) {
        const rmBtn = document.createElement('button');
        rmBtn.type = 'button';
        rmBtn.className = 'queue-ghost-rm';
        rmBtn.title = 'Remove from queue';
        rmBtn.setAttribute('aria-label', 'Remove queued message');
        rmBtn.innerHTML = makeXSvg();
        rmBtn.addEventListener('click', () => onRemoveQueued(item.id));
        actions.append(rmBtn);
      }

      row.append(chev, text, actions);
      queueStrip.append(row);
    });

    if (queueViewMode === 'preview' && remaining > 0) {
      const footer = document.createElement('button');
      footer.type = 'button';
      footer.className = 'queue-ghost-overflow';
      footer.textContent = `+${remaining} more queued`;
      footer.title = 'Show all queued messages';
      footer.addEventListener('click', () => {
        queueViewMode = 'all';
        renderQueue();
      });
      queueStrip.append(footer);
    } else if (queueViewMode !== 'collapsed' && visible.length > 1) {
      const collapse = document.createElement('button');
      collapse.type = 'button';
      collapse.className = 'queue-ghost-overflow';
      collapse.textContent = 'show less';
      collapse.addEventListener('click', () => {
        queueViewMode = 'collapsed';
        renderQueue();
      });
      queueStrip.append(collapse);
    }
  };

  const syncSendVisual = () => {
    const hasText = Boolean(input.value.trim());
    const hasReadyAtt = uploads.hasReady();
    const hasSkillChips = skillsMenu.hasSkills();
    const isUploading = uploads.hasUploading();
    const hasContent = hasText || hasReadyAtt || hasSkillChips;
    if (isBusy && !hasContent) {
      // Nothing typed while running: keep single Stop button.
      stopInlineBtn.hidden = true;
      sendBtn.className = 'composer-send stop';
      sendBtn.setAttribute('aria-label', 'Stop generation');
      sendBtn.title = 'Stop current task';
      sendBtn.innerHTML = ICONS.stop;
      sendBtn.disabled = false;
    } else if (isBusy && hasContent) {
      // Typing while running: primary action becomes Queue (does NOT stop current task),
      // while keeping a separate Stop button right beside it.
      stopInlineBtn.hidden = false;
      sendBtn.className = `composer-send${isLive && !isUploading ? ' ready' : ''}`;
      sendBtn.setAttribute('aria-label', isUploading ? 'Uploading files…' : 'Queue message');
      sendBtn.title = isUploading ? 'Wait for uploads to finish' : 'Add message to queue (runs after current turn)';
      sendBtn.innerHTML = ICONS.arrowUp;
      sendBtn.disabled = isUploading;
    } else {
      stopInlineBtn.hidden = true;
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
      : (hasFiles ? 'Tell Claude what to do with the file' : 'Message Claude Code…');
  };

  const autoResize = () => {
    input.style.height = 'auto';
    input.style.height = `${Math.min(170, input.scrollHeight)}px`;
    const isBuddyTrigger = isBuddyTriggerText(input.value);
    box.classList.toggle('buddy-rainbow-active', isBuddyTrigger);
    buddy.setInputText(input.value);
    syncSendVisual();
  };

  const submit = () => {
    const text = input.value.trim();
    if (text && parseBuddyCommand(text) && !uploads.hasReady() && !skillsMenu.hasSkills()) {
      input.value = '';
      autoResize();
      void buddy.handleCommand(text).catch(() => {});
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
      if (text) buddy.handleUserMessage(text);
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
    if (text) buddy.handleUserMessage(text);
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
    // Mirrors Claude Code REPL: ArrowUp at start of empty input pops queued messages for editing.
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
    openBuddy: () => buddy.openSheet(),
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
    update(state) {
      isBusy = Boolean(state.busy);
      isLive = state.connection === 'live';
      buddy.update(state.buddy);
      const nextMode = state.session?.permissionMode || 'default';
      if (nextMode !== currentPermMode) {
        currentPermMode = nextMode;
        syncModePill();
      }
      syncSendVisual();
    },
  };
}
