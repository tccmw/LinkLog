(function bootstrapLinkLog() {
  if (window.top !== window) {
    return;
  }

  const HIGHLIGHT_NAME = "linklog-highlight";
  const ROOT_ATTR = "data-linklog-root";
  const MEMO_BADGE_ATTR = "data-linklog-memo-badge";
  const state = {
    page: null,
    resolvedHighlights: [],
    selectionRange: null,
    menu: null,
    toast: null,
    memoLayer: null,
    activeMemoId: null,
    activePopover: null,
    activeMemoButton: null,
    navigatorRoot: null,
    navigatorToggleButton: null,
    navigatorPanel: null,
    navigatorFilterButton: null,
    navigatorList: null,
    navigatorOpen: false,
    navigatorMemoOnly: false,
    lastUrl: normalizeUrl(location.href)
  };

  const MEMO_BUTTON_COPY = {
    add: "메모 추가",
    edit: "메모"
  };

  function normalizeUrl(rawUrl) {
    const url = new URL(rawUrl);
    url.hash = "";
    return url.toString();
  }

  function normalizeText(value) {
    return String(value).replace(/\s+/g, " ").trim();
  }

  function truncateText(value, length = 84) {
    const text = String(value ?? "").trim();

    if (text.length <= length) {
      return text;
    }

    return `${text.slice(0, length).trimEnd()}...`;
  }

  function escapeHtml(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function isSupportedUrl(rawUrl) {
    try {
      const url = new URL(rawUrl);
      return url.protocol === "http:" || url.protocol === "https:";
    } catch (_error) {
      return false;
    }
  }

  function clamp(value, min, max) {
    return Math.min(Math.max(value, min), max);
  }

  function isIgnoredTextNode(node) {
    const parent = node.parentElement;

    if (!parent) {
      return true;
    }

    if (parent.closest(`[${ROOT_ATTR}]`)) {
      return true;
    }

    const blocked = parent.closest("script, style, noscript, textarea, input, select, option");
    return Boolean(blocked);
  }

  function createTextWalker() {
    return document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        return isIgnoredTextNode(node)
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_ACCEPT;
      }
    });
  }

  function collectPageText() {
    const walker = createTextWalker();
    let text = "";
    let node;

    while ((node = walker.nextNode())) {
      text += node.nodeValue;
    }

    return text;
  }

  function calculateOffsets(range) {
    if (!(range.startContainer instanceof Text) || !(range.endContainer instanceof Text)) {
      return null;
    }

    const walker = createTextWalker();
    let start = 0;
    let end = 0;
    let startFound = false;
    let endFound = false;
    let node;

    while ((node = walker.nextNode())) {
      const length = node.nodeValue.length;

      if (!startFound) {
        if (node === range.startContainer) {
          start += range.startOffset;
          startFound = true;
        } else {
          start += length;
        }
      }

      if (!endFound) {
        if (node === range.endContainer) {
          end += range.endOffset;
          endFound = true;
          break;
        } else {
          end += length;
        }
      }
    }

    if (!startFound || !endFound || end <= start) {
      return null;
    }

    return { start, end };
  }

  function createRangeFromOffsets(start, end) {
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
      return null;
    }

    const walker = createTextWalker();
    let currentOffset = 0;
    let startNode = null;
    let endNode = null;
    let startOffset = 0;
    let endOffset = 0;
    let node;

    while ((node = walker.nextNode())) {
      const nextOffset = currentOffset + node.nodeValue.length;

      if (!startNode && start >= currentOffset && start <= nextOffset) {
        startNode = node;
        startOffset = start - currentOffset;
      }

      if (!endNode && end >= currentOffset && end <= nextOffset) {
        endNode = node;
        endOffset = end - currentOffset;
      }

      if (startNode && endNode) {
        break;
      }

      currentOffset = nextOffset;
    }

    if (!startNode || !endNode) {
      return null;
    }

    const range = document.createRange();
    range.setStart(startNode, startOffset);
    range.setEnd(endNode, endOffset);
    return range;
  }

  function getOccurrenceIndex(text, target, startOffset) {
    if (!target) {
      return 0;
    }

    let index = 0;
    let count = 0;

    while ((index = text.indexOf(target, index)) !== -1 && index < startOffset) {
      count += 1;
      index += Math.max(1, target.length);
    }

    return count;
  }

  function findOffsetByOccurrence(text, target, occurrenceIndex) {
    if (!target) {
      return null;
    }

    let index = -1;
    let fromIndex = 0;

    for (let count = 0; count <= occurrenceIndex; count += 1) {
      index = text.indexOf(target, fromIndex);

      if (index === -1) {
        return null;
      }

      fromIndex = index + Math.max(1, target.length);
    }

    return index;
  }

  function matchesHighlightText(rangeText, highlightText) {
    return normalizeText(rangeText) === normalizeText(highlightText);
  }

  function resolveRange(highlight) {
    const sourceText = highlight.exactText || highlight.text;

    if (Number.isFinite(highlight.startOffset) && Number.isFinite(highlight.endOffset)) {
      const offsetRange = createRangeFromOffsets(highlight.startOffset, highlight.endOffset);

      if (offsetRange && matchesHighlightText(offsetRange.toString(), sourceText)) {
        return offsetRange;
      }
    }

    const pageText = collectPageText();
    const start = findOffsetByOccurrence(pageText, sourceText, highlight.occurrenceIndex || 0);

    if (!Number.isFinite(start)) {
      return null;
    }

    return createRangeFromOffsets(start, start + sourceText.length);
  }

  function ensureUi() {
    if (!document.body) {
      return;
    }

    if (!document.getElementById("linklog-inline-style")) {
      const style = document.createElement("style");
      style.id = "linklog-inline-style";
      style.textContent = `
        ::highlight(${HIGHLIGHT_NAME}) {
          background: rgba(255, 214, 126, 0.38);
          text-decoration: underline;
          text-decoration-color: rgba(199, 94, 35, 0.9);
          text-decoration-thickness: 2px;
        }

        [${ROOT_ATTR}] {
          font-family: "Segoe UI Variable", "Pretendard", "Noto Sans KR", sans-serif;
        }

        #linklog-selection-menu {
          position: fixed;
          z-index: 2147483647;
          display: none;
          align-items: center;
          gap: 8px;
          padding: 10px;
          border: 1px solid rgba(17, 35, 33, 0.12);
          border-radius: 999px;
          background: rgba(255, 248, 238, 0.98);
          box-shadow: 0 16px 32px rgba(22, 29, 28, 0.16);
          backdrop-filter: blur(12px);
        }

        #linklog-selection-menu button {
          border: 0;
          border-radius: 999px;
          padding: 10px 14px;
          font: inherit;
          font-size: 13px;
          font-weight: 700;
          color: #eff8f6;
          background: linear-gradient(135deg, #1d6b66, #0f4a46);
          cursor: pointer;
        }

        #linklog-selection-menu span {
          color: #5c564c;
          font-size: 12px;
          white-space: nowrap;
        }

        #linklog-toast {
          position: fixed;
          right: 18px;
          bottom: 18px;
          z-index: 2147483647;
          display: none;
          max-width: 280px;
          padding: 12px 14px;
          border-radius: 14px;
          background: rgba(24, 32, 31, 0.92);
          color: #fff7ee;
          font-size: 13px;
          line-height: 1.45;
          box-shadow: 0 16px 32px rgba(22, 29, 28, 0.28);
        }

        #linklog-memo-layer {
          position: absolute;
          left: 0;
          top: 0;
          z-index: 2147483646;
          pointer-events: none;
          isolation: isolate;
        }

        .linklog-memo-badge {
          position: absolute;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 6px 10px;
          border: 0;
          border-radius: 999px;
          background: rgba(29, 107, 102, 0.96);
          color: #f7fbfa;
          font: inherit;
          font-size: 12px;
          font-weight: 700;
          line-height: 1;
          cursor: pointer;
          box-shadow: 0 12px 26px rgba(15, 47, 44, 0.18);
          pointer-events: auto;
        }

        .linklog-memo-badge[data-kind="add"] {
          background: rgba(216, 114, 53, 0.94);
        }

        .linklog-memo-badge::before {
          content: "";
          width: 6px;
          height: 6px;
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.78);
        }

        .linklog-memo-badge[data-active="true"] {
          background: rgba(216, 114, 53, 0.96);
        }

        .linklog-memo-popover {
          position: absolute;
          width: min(280px, calc(100vw - 24px));
          padding: 14px;
          border: 1px solid rgba(17, 35, 33, 0.12);
          border-radius: 16px;
          background: rgba(255, 250, 243, 0.98);
          color: #1d1b18;
          box-shadow: 0 18px 38px rgba(22, 29, 28, 0.18);
          backdrop-filter: blur(12px);
          pointer-events: auto;
        }

        .linklog-memo-popover-title {
          margin: 0;
          font-size: 11px;
          font-weight: 700;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          color: #1d6b66;
        }

        .linklog-memo-popover-excerpt {
          margin: 8px 0 0;
          font-size: 12px;
          line-height: 1.55;
          color: #6f665b;
        }

        .linklog-memo-popover-body {
          margin: 10px 0 0;
          font-size: 13px;
          line-height: 1.6;
          color: #1d1b18;
          white-space: pre-wrap;
        }

        .linklog-memo-popover-textarea {
          width: 100%;
          min-height: 88px;
          margin-top: 10px;
          padding: 10px 12px;
          border: 1px solid rgba(124, 108, 84, 0.22);
          border-radius: 12px;
          background: rgba(255, 255, 255, 0.88);
          color: #1d1b18;
          font: inherit;
          font-size: 13px;
          line-height: 1.55;
          resize: vertical;
        }

        .linklog-memo-popover-actions {
          display: flex;
          gap: 8px;
          margin-top: 12px;
        }

        .linklog-memo-popover-button {
          border: 0;
          border-radius: 999px;
          padding: 8px 12px;
          font: inherit;
          font-size: 12px;
          font-weight: 700;
          cursor: pointer;
        }

        .linklog-memo-popover-button[data-tone="primary"] {
          background: linear-gradient(135deg, #1d6b66, #0f4a46);
          color: #f7fbfa;
        }

        .linklog-memo-popover-button[data-tone="secondary"] {
          background: rgba(29, 107, 102, 0.12);
          color: #0f4a46;
        }

        .linklog-memo-popover-button[data-tone="danger"] {
          background: rgba(216, 114, 53, 0.12);
          color: #8f3e1f;
        }

        #linklog-navigator {
          position: fixed;
          left: 18px;
          bottom: 18px;
          z-index: 2147483645;
          width: min(320px, calc(100vw - 24px));
          pointer-events: none;
        }

        #linklog-navigator[hidden] {
          display: none;
        }

        #linklog-navigator-toggle {
          border: 0;
          border-radius: 999px;
          padding: 10px 14px;
          background: rgba(24, 32, 31, 0.94);
          color: #fff7ee;
          font: inherit;
          font-size: 13px;
          font-weight: 700;
          box-shadow: 0 14px 30px rgba(22, 29, 28, 0.2);
          cursor: pointer;
          pointer-events: auto;
        }

        #linklog-navigator-toggle[data-active="true"] {
          background: rgba(29, 107, 102, 0.96);
        }

        #linklog-navigator-panel {
          margin-top: 10px;
          padding: 14px;
          border: 1px solid rgba(17, 35, 33, 0.12);
          border-radius: 18px;
          background: rgba(255, 250, 243, 0.98);
          box-shadow: 0 18px 38px rgba(22, 29, 28, 0.18);
          backdrop-filter: blur(12px);
          pointer-events: auto;
        }

        #linklog-navigator-panel[hidden] {
          display: none;
        }

        .linklog-navigator-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
        }

        .linklog-navigator-title {
          margin: 0;
          font-size: 12px;
          font-weight: 700;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          color: #1d6b66;
        }

        .linklog-navigator-filter {
          border: 0;
          border-radius: 999px;
          padding: 7px 10px;
          background: rgba(29, 107, 102, 0.12);
          color: #0f4a46;
          font: inherit;
          font-size: 12px;
          font-weight: 700;
          cursor: pointer;
        }

        .linklog-navigator-filter[data-active="true"] {
          background: rgba(216, 114, 53, 0.14);
          color: #8f3e1f;
        }

        .linklog-navigator-list {
          display: grid;
          gap: 8px;
          margin-top: 12px;
          max-height: 280px;
          overflow-y: auto;
        }

        .linklog-navigator-item,
        .linklog-navigator-empty {
          width: 100%;
          padding: 12px;
          border: 1px solid rgba(124, 108, 84, 0.16);
          border-radius: 14px;
          background: rgba(255, 255, 255, 0.84);
          text-align: left;
        }

        .linklog-navigator-item {
          cursor: pointer;
        }

        .linklog-navigator-item-title {
          margin: 0;
          font-size: 13px;
          font-weight: 700;
          line-height: 1.5;
          color: #1d1b18;
        }

        .linklog-navigator-item-meta {
          display: flex;
          align-items: center;
          gap: 8px;
          margin-top: 8px;
          font-size: 11px;
          color: #6f665b;
        }

        .linklog-navigator-item-badge {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          padding: 4px 8px;
          border-radius: 999px;
          background: rgba(29, 107, 102, 0.12);
          color: #0f4a46;
          font-weight: 700;
        }

        .linklog-navigator-empty {
          font-size: 12px;
          line-height: 1.5;
          color: #6f665b;
        }
      `;
      document.documentElement.appendChild(style);
    }

    if (!state.menu) {
      const menu = document.createElement("div");
      menu.id = "linklog-selection-menu";
      menu.setAttribute(ROOT_ATTR, "true");
      menu.innerHTML = `
        <button type="button">밑줄 저장</button>
        <span>현재 URL에 저장됩니다</span>
      `;

      const button = menu.querySelector("button");
      button.addEventListener("click", saveCurrentSelection);
      document.body.appendChild(menu);
      state.menu = menu;
    }

    if (!state.toast) {
      const toast = document.createElement("div");
      toast.id = "linklog-toast";
      toast.setAttribute(ROOT_ATTR, "true");
      document.body.appendChild(toast);
      state.toast = toast;
    }

    if (!state.memoLayer) {
      const memoLayer = document.createElement("div");
      memoLayer.id = "linklog-memo-layer";
      memoLayer.setAttribute(ROOT_ATTR, "true");
      document.body.appendChild(memoLayer);
      state.memoLayer = memoLayer;
    }

    if (!state.navigatorRoot) {
      const navigatorRoot = document.createElement("div");
      navigatorRoot.id = "linklog-navigator";
      navigatorRoot.setAttribute(ROOT_ATTR, "true");
      navigatorRoot.hidden = true;

      const toggleButton = document.createElement("button");
      toggleButton.id = "linklog-navigator-toggle";
      toggleButton.type = "button";
      toggleButton.textContent = "LinkLog 0";
      toggleButton.dataset.active = "false";

      const panel = document.createElement("section");
      panel.id = "linklog-navigator-panel";
      panel.hidden = true;

      const head = document.createElement("div");
      head.className = "linklog-navigator-head";

      const title = document.createElement("p");
      title.className = "linklog-navigator-title";
      title.textContent = "현재 페이지 밑줄";

      const filterButton = document.createElement("button");
      filterButton.type = "button";
      filterButton.className = "linklog-navigator-filter";
      filterButton.textContent = "메모만";
      filterButton.dataset.active = "false";

      const list = document.createElement("div");
      list.className = "linklog-navigator-list";

      head.append(title, filterButton);
      panel.append(head, list);
      navigatorRoot.append(toggleButton, panel);
      document.body.appendChild(navigatorRoot);

      toggleButton.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        setNavigatorOpen(!state.navigatorOpen);
      });

      filterButton.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        state.navigatorMemoOnly = !state.navigatorMemoOnly;
        renderNavigator(state.resolvedHighlights);
      });

      list.addEventListener("click", (event) => {
        const target = event.target;

        if (!(target instanceof HTMLElement)) {
          return;
        }

        const button = target.closest("[data-highlight-id]");

        if (!(button instanceof HTMLElement)) {
          return;
        }

        const highlightId = button.dataset.highlightId;

        if (!highlightId) {
          return;
        }

        focusHighlight(highlightId);
      });

      state.navigatorRoot = navigatorRoot;
      state.navigatorToggleButton = toggleButton;
      state.navigatorPanel = panel;
      state.navigatorFilterButton = filterButton;
      state.navigatorList = list;
    }
  }

  function getHighlightCollection() {
    if (!window.CSS?.highlights || typeof Highlight === "undefined") {
      return null;
    }

    let collection = CSS.highlights.get(HIGHLIGHT_NAME);

    if (!collection) {
      collection = new Highlight();
      CSS.highlights.set(HIGHLIGHT_NAME, collection);
    }

    return collection;
  }

  function getResolvedHighlights() {
    const highlights = state.page?.highlights ?? [];

    return highlights
      .map((highlight) => {
        const range = resolveRange(highlight);
        return range ? { highlight, range } : null;
      })
      .filter(Boolean);
  }

  function getRangeAnchorRect(range) {
    const rects = Array.from(range.getClientRects()).filter((rect) => rect.width || rect.height);

    if (rects.length) {
      return rects[rects.length - 1];
    }

    return range.getBoundingClientRect();
  }

  function closeMemoPopover() {
    if (state.activePopover) {
      state.activePopover.remove();
    }

    if (state.activeMemoButton) {
      state.activeMemoButton.dataset.active = "false";
    }

    state.activePopover = null;
    state.activeMemoButton = null;
    state.activeMemoId = null;
  }

  function setNavigatorOpen(isOpen) {
    state.navigatorOpen = isOpen;

    if (!state.navigatorPanel || !state.navigatorToggleButton) {
      return;
    }

    state.navigatorPanel.hidden = !isOpen;
    state.navigatorToggleButton.dataset.active = String(isOpen);
  }

  function renderHighlightRanges(resolvedHighlights) {
    const collection = getHighlightCollection();

    if (!collection) {
      return;
    }

    collection.clear();

    resolvedHighlights.forEach(({ range }) => {
      collection.add(range);
    });
  }

  function renderMemoPopover(item, button, anchorRect) {
    closeMemoPopover();

    if (!state.memoLayer) {
      return;
    }

    const popover = document.createElement("div");
    popover.className = "linklog-memo-popover";
    popover.setAttribute(ROOT_ATTR, "true");

    const title = document.createElement("p");
    title.className = "linklog-memo-popover-title";
    title.textContent = "LinkLog Memo";

    const excerpt = document.createElement("p");
    excerpt.className = "linklog-memo-popover-excerpt";
    excerpt.textContent = item.highlight.text;

    const textarea = document.createElement("textarea");
    textarea.className = "linklog-memo-popover-textarea";
    textarea.placeholder = "이 하이라이트에 남길 메모를 적어보세요.";
    textarea.value = item.highlight.memo || "";

    const actions = document.createElement("div");
    actions.className = "linklog-memo-popover-actions";

    const saveButton = document.createElement("button");
    saveButton.type = "button";
    saveButton.className = "linklog-memo-popover-button";
    saveButton.dataset.tone = "primary";
    saveButton.textContent = "메모 저장";

    const closeButton = document.createElement("button");
    closeButton.type = "button";
    closeButton.className = "linklog-memo-popover-button";
    closeButton.dataset.tone = "secondary";
    closeButton.textContent = "닫기";

    actions.append(saveButton, closeButton);

    const deleteHighlightButton = document.createElement("button");
    deleteHighlightButton.type = "button";
    deleteHighlightButton.className = "linklog-memo-popover-button";
    deleteHighlightButton.dataset.tone = "danger";
    deleteHighlightButton.textContent = "밑줄 삭제";
    actions.append(deleteHighlightButton);

    if (String(item.highlight.memo ?? "").trim()) {
      const clearButton = document.createElement("button");
      clearButton.type = "button";
      clearButton.className = "linklog-memo-popover-button";
      clearButton.dataset.tone = "danger";
      clearButton.textContent = "메모 삭제";
      actions.append(clearButton);

      clearButton.addEventListener("click", async (event) => {
        event.preventDefault();
        event.stopPropagation();
        await saveHighlightMemo(item.highlight.id, "");
      });
    }

    saveButton.addEventListener("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      await saveHighlightMemo(item.highlight.id, textarea.value);
    });

    closeButton.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      closeMemoPopover();
    });

    deleteHighlightButton.addEventListener("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      await deleteHighlight(item.highlight.id);
    });

    textarea.addEventListener("keydown", async (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        await saveHighlightMemo(item.highlight.id, textarea.value);
      }
    });

    popover.append(title, excerpt, textarea, actions);
    state.memoLayer.appendChild(popover);

    const popoverWidth = popover.offsetWidth || 280;
    const popoverHeight = popover.offsetHeight || 120;
    const minLeft = window.scrollX + 12;
    const maxLeft = window.scrollX + window.innerWidth - popoverWidth - 12;
    const left = clamp(window.scrollX + anchorRect.left, minLeft, Math.max(minLeft, maxLeft));

    let top = window.scrollY + anchorRect.bottom + 12;
    const maxBottom = window.scrollY + window.innerHeight - 12;

    if (top + popoverHeight > maxBottom) {
      top = Math.max(window.scrollY + 12, window.scrollY + anchorRect.top - popoverHeight - 12);
    }

    popover.style.left = `${left}px`;
    popover.style.top = `${top}px`;

    button.dataset.active = "true";
    state.activePopover = popover;
    state.activeMemoButton = button;
    state.activeMemoId = item.highlight.id;
    window.setTimeout(() => textarea.focus(), 0);
  }

  function toggleMemoPopover(item, button, anchorRect) {
    if (state.activeMemoId === item.highlight.id) {
      closeMemoPopover();
      return;
    }

    renderMemoPopover(item, button, anchorRect);
  }

  function renderMemoBadges(resolvedHighlights) {
    ensureUi();

    if (!state.memoLayer) {
      return;
    }

    closeMemoPopover();
    state.memoLayer.textContent = "";

    if (!resolvedHighlights.length) {
      return;
    }

    const placements = [];

    resolvedHighlights.forEach((item) => {
      const anchorRect = getRangeAnchorRect(item.range);

      if (!anchorRect.width && !anchorRect.height) {
        return;
      }

      const button = document.createElement("button");
      button.type = "button";
      button.className = "linklog-memo-badge";
      button.textContent = String(item.highlight.memo ?? "").trim()
        ? MEMO_BUTTON_COPY.edit
        : MEMO_BUTTON_COPY.add;
      button.dataset.kind = String(item.highlight.memo ?? "").trim() ? "edit" : "add";
      button.dataset.active = "false";
      button.setAttribute(ROOT_ATTR, "true");
      button.setAttribute(MEMO_BADGE_ATTR, item.highlight.id);
      state.memoLayer.appendChild(button);

      const buttonWidth = button.offsetWidth || 52;
      const buttonHeight = button.offsetHeight || 28;
      const minLeft = window.scrollX + 12;
      const maxLeft = window.scrollX + window.innerWidth - buttonWidth - 12;
      const left = clamp(window.scrollX + anchorRect.right + 10, minLeft, Math.max(minLeft, maxLeft));
      let top = window.scrollY + anchorRect.top - 4;

      for (let index = placements.length - 1; index >= 0; index -= 1) {
        const previous = placements[index];

        if (Math.abs(previous.left - left) < 100 && top < previous.bottom + 6) {
          top = previous.bottom + 6;
        }
      }

      button.style.left = `${left}px`;
      button.style.top = `${top}px`;

      placements.push({
        left,
        bottom: top + buttonHeight
      });

      button.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        toggleMemoPopover(item, button, anchorRect);
      });
    });
  }

  function renderNavigator(resolvedHighlights) {
    ensureUi();

    if (!state.navigatorRoot || !state.navigatorToggleButton || !state.navigatorList || !state.navigatorFilterButton) {
      return;
    }

    const totalCount = resolvedHighlights.length;
    state.navigatorRoot.hidden = totalCount === 0;

    if (totalCount === 0) {
      setNavigatorOpen(false);
      state.navigatorList.innerHTML = "";
      return;
    }

    state.navigatorToggleButton.textContent = `LinkLog ${totalCount}`;
    state.navigatorFilterButton.dataset.active = String(state.navigatorMemoOnly);

    const filteredHighlights = resolvedHighlights.filter((item) => {
      if (!state.navigatorMemoOnly) {
        return true;
      }

      return Boolean(String(item.highlight.memo ?? "").trim());
    });

    if (!filteredHighlights.length) {
      state.navigatorList.innerHTML = `
        <div class="linklog-navigator-empty">
          메모가 있는 밑줄이 없습니다. 필터를 해제하면 전체 밑줄을 다시 볼 수 있습니다.
        </div>
      `;
      return;
    }

    state.navigatorList.innerHTML = filteredHighlights
      .map((item, index) => {
        const hasMemo = Boolean(String(item.highlight.memo ?? "").trim());
        const memoMeta = hasMemo ? '<span class="linklog-navigator-item-badge">메모 있음</span>' : "";

        return `
          <button class="linklog-navigator-item" type="button" data-highlight-id="${escapeHtml(item.highlight.id)}">
            <p class="linklog-navigator-item-title">${escapeHtml(truncateText(item.highlight.text, 92))}</p>
            <div class="linklog-navigator-item-meta">
              <span>#${index + 1}</span>
              ${memoMeta}
            </div>
          </button>
        `;
      })
      .join("");
  }

  async function saveHighlightMemo(highlightId, memo) {
    try {
      const response = await request("UPDATE_HIGHLIGHT_MEMO", {
        url: location.href,
        title: document.title || "",
        highlightId,
        memo
      });

      state.page = response.page;
      renderPageDecorations();
      showToast(String(memo).trim() ? "메모를 저장했습니다." : "메모를 삭제했습니다.");
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error));
    }
  }

  function focusHighlight(highlightId) {
    const item = state.resolvedHighlights.find((entry) => entry.highlight.id === highlightId);

    if (!item) {
      return;
    }

    closeMemoPopover();

    const rect = getRangeAnchorRect(item.range);
    const targetTop = Math.max(0, window.scrollY + rect.top - 140);
    window.scrollTo({
      top: targetTop,
      behavior: "smooth"
    });

    window.setTimeout(() => {
      const nextRect = getRangeAnchorRect(item.range);
      const badge = state.memoLayer?.querySelector(`[${MEMO_BADGE_ATTR}="${highlightId}"]`);

      if (badge instanceof HTMLButtonElement) {
        renderMemoPopover(item, badge, nextRect);
      }
    }, 220);
  }

  async function deleteHighlight(highlightId) {
    try {
      const response = await request("DELETE_HIGHLIGHT", {
        url: location.href,
        title: document.title || "",
        highlightId
      });

      state.page = response.page;
      renderPageDecorations();
      showToast("밑줄을 삭제했습니다.");
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error));
    }
  }

  function renderPageDecorations() {
    const resolvedHighlights = getResolvedHighlights();
    state.resolvedHighlights = resolvedHighlights;
    renderHighlightRanges(resolvedHighlights);
    renderMemoBadges(resolvedHighlights);
    renderNavigator(resolvedHighlights);
  }

  function showToast(message) {
    ensureUi();

    if (!state.toast) {
      return;
    }

    state.toast.textContent = message;
    state.toast.style.display = "block";

    window.clearTimeout(showToast.timeoutId);
    showToast.timeoutId = window.setTimeout(() => {
      if (state.toast) {
        state.toast.style.display = "none";
      }
    }, 2200);
  }

  function hideMenu() {
    if (!state.menu) {
      return;
    }

    state.menu.style.display = "none";
  }

  function showMenuForRange(range) {
    ensureUi();

    if (!state.menu) {
      return;
    }

    const rect = range.getBoundingClientRect();

    if (!rect.width && !rect.height) {
      hideMenu();
      return;
    }

    state.menu.style.display = "flex";
    state.menu.style.top = `${Math.max(12, rect.top - 54)}px`;
    state.menu.style.left = `${Math.min(
      Math.max(12, rect.left),
      window.innerWidth - state.menu.offsetWidth - 12
    )}px`;
  }

  function getValidSelectionRange() {
    const selection = window.getSelection();

    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
      return null;
    }

    const range = selection.getRangeAt(0);
    const text = normalizeText(range.toString());

    if (!text || range.collapsed) {
      return null;
    }

    if (!document.body.contains(range.commonAncestorContainer)) {
      return null;
    }

    const ancestorElement =
      range.commonAncestorContainer instanceof Element
        ? range.commonAncestorContainer
        : range.commonAncestorContainer.parentElement;

    if (ancestorElement?.closest(`[${ROOT_ATTR}]`)) {
      return null;
    }

    return range.cloneRange();
  }

  async function request(type, payload) {
    const response = await chrome.runtime.sendMessage({ type, payload });

    if (!response?.ok) {
      throw new Error(response?.error || "요청 처리에 실패했습니다.");
    }

    return response;
  }

  async function loadPageData() {
    if (!isSupportedUrl(location.href)) {
      return;
    }

    const response = await request("GET_PAGE_DATA", {
      url: location.href,
      title: document.title || ""
    });

    state.page = response.page;
    renderPageDecorations();
  }

  async function saveCurrentSelection() {
    if (!state.selectionRange) {
      hideMenu();
      return;
    }

    const range = state.selectionRange.cloneRange();
    const exactText = range.toString();
    const text = normalizeText(exactText);
    const offsets = calculateOffsets(range);

    if (!text || !offsets) {
      showToast("이 선택은 저장할 수 없습니다.");
      hideMenu();
      return;
    }

    try {
      const pageText = collectPageText();
      const occurrenceIndex = getOccurrenceIndex(pageText, exactText, offsets.start);
      const response = await request("SAVE_HIGHLIGHT", {
        url: location.href,
        title: document.title || "",
        highlight: {
          text,
          exactText,
          memo: "",
          createdAt: new Date().toISOString(),
          startOffset: offsets.start,
          endOffset: offsets.end,
          occurrenceIndex
        }
      });

      state.page = response.page;
      renderPageDecorations();
      showToast(response.created ? "밑줄을 저장했습니다." : "이미 저장된 문장입니다.");
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error));
    } finally {
      state.selectionRange = null;
      hideMenu();
      window.getSelection()?.removeAllRanges();
    }
  }

  function handleSelectionRequest() {
    if (!isSupportedUrl(location.href)) {
      return;
    }

    const range = getValidSelectionRange();

    if (!range) {
      state.selectionRange = null;
      hideMenu();
      return;
    }

    state.selectionRange = range;
    showMenuForRange(range);
  }

  function watchUrlChanges() {
    const notify = () => window.dispatchEvent(new Event("linklog:urlchange"));
    const originalPushState = history.pushState;
    const originalReplaceState = history.replaceState;

    history.pushState = function pushStateWrapper(...args) {
      const result = originalPushState.apply(this, args);
      notify();
      return result;
    };

    history.replaceState = function replaceStateWrapper(...args) {
      const result = originalReplaceState.apply(this, args);
      notify();
      return result;
    };

    window.addEventListener("popstate", notify);
    window.addEventListener("linklog:urlchange", async () => {
      const nextUrl = normalizeUrl(location.href);

      if (nextUrl === state.lastUrl) {
        return;
      }

      state.lastUrl = nextUrl;
      state.selectionRange = null;
      hideMenu();
      closeMemoPopover();
      await loadPageData();
    });
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type !== "PAGE_DATA_UPDATED" || !message.payload?.page) {
      return;
    }

    const currentUrl = normalizeUrl(location.href);

    if (message.payload.page.url !== currentUrl) {
      return;
    }

    state.page = message.payload.page;
    renderPageDecorations();
  });

  document.addEventListener("mouseup", handleSelectionRequest);
  document.addEventListener("keyup", (event) => {
    if (event.key === "Shift") {
      handleSelectionRequest();
    }
  });

  document.addEventListener("mousedown", (event) => {
    const target = event.target;

    if (target instanceof Element && target.closest(`[${ROOT_ATTR}]`)) {
      return;
    }

    hideMenu();
    closeMemoPopover();
    setNavigatorOpen(false);
  });

  window.addEventListener("resize", () => {
    hideMenu();
    renderPageDecorations();
  });

  window.addEventListener("load", () => {
    renderPageDecorations();
  });

  ensureUi();
  watchUrlChanges();
  loadPageData().catch((error) => {
    console.error("[LinkLog] failed to load page data", error);
  });
})();
