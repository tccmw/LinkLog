const state = {
  activeTab: null,
  page: null,
  savedPages: [],
  savedPagesQuery: ""
};

const elements = {
  summaryPanel: document.getElementById("summaryPanel"),
  highlightsPanel: document.getElementById("highlightsPanel"),
  pageTitle: document.getElementById("pageTitle"),
  pageUrl: document.getElementById("pageUrl"),
  summaryInput: document.getElementById("summaryInput"),
  saveSummaryButton: document.getElementById("saveSummaryButton"),
  summaryMeta: document.getElementById("summaryMeta"),
  highlightCount: document.getElementById("highlightCount"),
  highlightsList: document.getElementById("highlightsList"),
  savedPagesSearchInput: document.getElementById("savedPagesSearchInput"),
  savedPagesCount: document.getElementById("savedPagesCount"),
  savedPagesList: document.getElementById("savedPagesList"),
  exportBackupButton: document.getElementById("exportBackupButton"),
  importBackupButton: document.getElementById("importBackupButton"),
  clearAllDataButton: document.getElementById("clearAllDataButton"),
  backupFileInput: document.getElementById("backupFileInput"),
  statusMessage: document.getElementById("statusMessage")
};

function normalizeUrl(rawUrl) {
  const url = new URL(rawUrl);
  url.hash = "";
  return url.toString();
}

function isSupportedUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch (_error) {
    return false;
  }
}

function formatDate(value) {
  if (!value) {
    return "방금";
  }

  return new Intl.DateTimeFormat("ko-KR", {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(new Date(value));
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function truncateText(value, length = 120) {
  const text = String(value ?? "").trim();
  if (text.length <= length) {
    return text;
  }

  return `${text.slice(0, length).trimEnd()}...`;
}

function createBackupFilename() {
  const stamp = new Date()
    .toISOString()
    .replaceAll(":", "-")
    .replaceAll(".", "-");

  return `linklog-backup-${stamp}.json`;
}

function hasStoredContent(page) {
  return Boolean(String(page?.summary ?? "").trim() || (page?.highlights?.length ?? 0) > 0);
}

function toSavedPageItem(page) {
  return {
    url: page.url,
    title: page.title || "제목 없음",
    summary: page.summary || "",
    highlightCount: page.highlights?.length ?? 0,
    updatedAt: page.updatedAt || null
  };
}

function sortSavedPages(pages) {
  return [...pages].sort((left, right) => {
    const leftTime = Date.parse(left.updatedAt || 0);
    const rightTime = Date.parse(right.updatedAt || 0);
    return rightTime - leftTime;
  });
}

function setStatus(message, tone = "neutral") {
  if (!message) {
    elements.statusMessage.hidden = true;
    elements.statusMessage.textContent = "";
    elements.statusMessage.dataset.tone = "";
    return;
  }

  elements.statusMessage.hidden = false;
  elements.statusMessage.textContent = message;
  elements.statusMessage.dataset.tone = tone;
}

function setPanelsDisabled(disabled) {
  [elements.summaryPanel, elements.highlightsPanel].forEach((panel) => {
    panel.classList.toggle("is-disabled", disabled);
  });

  elements.summaryInput.disabled = disabled;
  elements.saveSummaryButton.disabled = disabled;
}

function setDataManagementDisabled(disabled) {
  [
    elements.exportBackupButton,
    elements.importBackupButton,
    elements.clearAllDataButton
  ].forEach((button) => {
    button.disabled = disabled;
  });
}

async function request(type, payload) {
  const response = await chrome.runtime.sendMessage({ type, payload });

  if (!response?.ok) {
    throw new Error(response?.error || "요청 처리에 실패했습니다.");
  }

  return response;
}

function renderUnsupportedState() {
  elements.pageTitle.textContent = "이 페이지에서는 LinkLog를 사용할 수 없습니다.";
  elements.pageUrl.textContent = "http 또는 https 페이지에서만 현재 페이지 저장 기능이 동작합니다.";
  elements.pageUrl.removeAttribute("href");
  elements.summaryInput.value = "";
  elements.summaryMeta.textContent = "지원되지 않는 페이지입니다.";
  elements.highlightCount.textContent = "0";
  elements.highlightsList.innerHTML = `
    <div class="empty-state">
      일반 웹페이지를 열면 요약과 밑줄 기능을 사용할 수 있습니다.
    </div>
  `;
  setPanelsDisabled(true);
  setStatus("현재 페이지 저장은 지원되지 않지만 저장한 페이지 목록은 볼 수 있습니다.", "neutral");
}

function renderCurrentPage() {
  if (!state.activeTab || !state.page) {
    return;
  }

  const hasSummary = Boolean(String(state.page.summary ?? "").trim());
  const hasHighlights = (state.page.highlights?.length ?? 0) > 0;

  elements.pageTitle.textContent = state.page.title || state.activeTab.title || "제목 없음";
  elements.pageUrl.textContent = state.page.url;
  elements.pageUrl.href = state.page.url;
  elements.summaryInput.value = state.page.summary || "";
  elements.summaryMeta.textContent = hasSummary || hasHighlights
    ? `마지막 업데이트 ${formatDate(state.page.updatedAt)}`
    : "이 페이지에는 아직 저장된 데이터가 없습니다.";

  renderHighlights();
  setPanelsDisabled(false);
}

function renderHighlights() {
  const highlights = state.page?.highlights ?? [];
  elements.highlightCount.textContent = String(highlights.length);

  if (!highlights.length) {
    elements.highlightsList.innerHTML = `
      <div class="empty-state">
        페이지에서 텍스트를 드래그하면 <strong>밑줄 저장</strong> 메뉴가 나타납니다.
      </div>
    `;
    return;
  }

  elements.highlightsList.innerHTML = highlights
    .map((highlight) => {
      const memo = highlight.memo ? highlight.memo : "";

      return `
        <article class="highlight-card" data-highlight-id="${highlight.id}">
          <p class="highlight-text">${escapeHtml(highlight.text)}</p>
          <p class="highlight-meta">저장 시각 ${escapeHtml(formatDate(highlight.createdAt))}</p>
          <textarea class="memo-input" data-role="memo" placeholder="짧은 메모를 남겨보세요.">${escapeHtml(memo)}</textarea>
          <div class="card-actions">
            <button class="button button-secondary" type="button" data-action="save-memo">메모 저장</button>
            <button class="button button-danger" type="button" data-action="delete-highlight">삭제</button>
          </div>
        </article>
      `;
    })
    .join("");
}

function renderSavedPages() {
  const query = state.savedPagesQuery.trim().toLowerCase();
  const currentUrl = state.activeTab?.url && isSupportedUrl(state.activeTab.url)
    ? normalizeUrl(state.activeTab.url)
    : null;

  const filteredPages = state.savedPages.filter((page) => {
    if (!query) {
      return true;
    }

    const haystack = [
      page.title,
      page.url,
      page.summary
    ]
      .join(" ")
      .toLowerCase();

    return haystack.includes(query);
  });

  elements.savedPagesCount.textContent = String(filteredPages.length);

  if (!state.savedPages.length) {
    elements.savedPagesList.innerHTML = `
      <div class="empty-state">
        아직 저장한 페이지가 없습니다. 현재 페이지에서 요약을 저장하거나 밑줄을 그어보세요.
      </div>
    `;
    return;
  }

  if (!filteredPages.length) {
    elements.savedPagesList.innerHTML = `
      <div class="empty-state">
        검색 결과가 없습니다. 다른 키워드로 검색해 보세요.
      </div>
    `;
    return;
  }

  elements.savedPagesList.innerHTML = filteredPages
    .map((page) => {
      const summary = truncateText(page.summary, 120);
      const summaryMarkup = summary
        ? `<p class="saved-page-summary">${escapeHtml(summary)}</p>`
        : `<p class="saved-page-summary saved-page-summary-muted">저장된 요약은 없고 밑줄만 저장된 페이지입니다.</p>`;
      const currentBadge = currentUrl === page.url
        ? '<span class="saved-page-badge">현재 페이지</span>'
        : "";

      return `
        <article class="saved-page-card">
          <div class="saved-page-head">
            <a class="saved-page-title" href="${escapeHtml(page.url)}" target="_blank" rel="noreferrer">
              ${escapeHtml(page.title || "제목 없음")}
            </a>
            ${currentBadge}
          </div>
          <a class="saved-page-link" href="${escapeHtml(page.url)}" target="_blank" rel="noreferrer">
            ${escapeHtml(page.url)}
          </a>
          ${summaryMarkup}
          <p class="saved-page-meta">
            밑줄 ${escapeHtml(page.highlightCount)}개 · 마지막 업데이트 ${escapeHtml(formatDate(page.updatedAt))}
          </p>
        </article>
      `;
    })
    .join("");
}

function syncSavedPagesFromPage(page) {
  const nextPages = state.savedPages.filter((item) => item.url !== page.url);

  if (hasStoredContent(page)) {
    nextPages.push(toSavedPageItem(page));
  }

  state.savedPages = sortSavedPages(nextPages);
  renderSavedPages();
}

async function loadActiveTab() {
  const [tab] = await chrome.tabs.query({
    active: true,
    currentWindow: true
  });

  state.activeTab = tab ?? null;

  if (!tab?.url || !isSupportedUrl(tab.url)) {
    state.page = null;
    renderUnsupportedState();
    return;
  }

  const response = await request("GET_PAGE_DATA", {
    url: tab.url,
    title: tab.title || ""
  });

  state.page = response.page;
  renderCurrentPage();
}

async function loadSavedPages() {
  const response = await request("LIST_SAVED_PAGES");
  state.savedPages = sortSavedPages(response.pages ?? []);
  renderSavedPages();
}

async function loadPopupData() {
  await Promise.all([loadActiveTab(), loadSavedPages()]);
}

function downloadBackup(backup) {
  const blob = new Blob([JSON.stringify(backup, null, 2)], {
    type: "application/json"
  });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = objectUrl;
  link.download = createBackupFilename();
  document.body.append(link);
  link.click();
  link.remove();

  window.setTimeout(() => {
    URL.revokeObjectURL(objectUrl);
  }, 0);
}

async function saveSummary() {
  if (!state.activeTab?.url || !isSupportedUrl(state.activeTab.url)) {
    return;
  }

  elements.saveSummaryButton.disabled = true;
  setStatus("요약을 저장하는 중입니다.", "neutral");

  try {
    const response = await request("SAVE_SUMMARY", {
      url: state.activeTab.url,
      title: state.activeTab.title || "",
      summary: elements.summaryInput.value
    });

    state.page = response.page;
    renderCurrentPage();
    syncSavedPagesFromPage(response.page);
    setStatus(hasStoredContent(response.page) ? "요약을 저장했습니다." : "이 페이지의 저장 데이터를 비웠습니다.", "success");
  } catch (error) {
    setStatus(error instanceof Error ? error.message : String(error), "error");
  } finally {
    elements.saveSummaryButton.disabled = false;
  }
}

async function saveMemo(highlightId, memo) {
  if (!state.activeTab?.url || !isSupportedUrl(state.activeTab.url)) {
    return;
  }

  setStatus("메모를 저장하는 중입니다.", "neutral");

  try {
    const response = await request("UPDATE_HIGHLIGHT_MEMO", {
      url: state.activeTab.url,
      title: state.activeTab.title || "",
      highlightId,
      memo
    });

    state.page = response.page;
    renderCurrentPage();
    syncSavedPagesFromPage(response.page);
    setStatus("메모를 저장했습니다.", "success");
  } catch (error) {
    setStatus(error instanceof Error ? error.message : String(error), "error");
  }
}

async function deleteHighlight(highlightId) {
  if (!state.activeTab?.url || !isSupportedUrl(state.activeTab.url)) {
    return;
  }

  setStatus("밑줄을 삭제하는 중입니다.", "neutral");

  try {
    const response = await request("DELETE_HIGHLIGHT", {
      url: state.activeTab.url,
      title: state.activeTab.title || "",
      highlightId
    });

    state.page = response.page;
    renderCurrentPage();
    syncSavedPagesFromPage(response.page);
    setStatus("밑줄을 삭제했습니다.", "success");
  } catch (error) {
    setStatus(error instanceof Error ? error.message : String(error), "error");
  }
}

async function exportBackup() {
  setDataManagementDisabled(true);
  setStatus("백업 파일을 준비하는 중입니다.", "neutral");

  try {
    const response = await request("EXPORT_BACKUP");
    downloadBackup(response.backup);
    setStatus(`${response.backup?.pageCount ?? 0}개 페이지를 JSON으로 내보냈습니다.`, "success");
  } catch (error) {
    setStatus(error instanceof Error ? error.message : String(error), "error");
  } finally {
    setDataManagementDisabled(false);
  }
}

async function importBackupFile(file) {
  setDataManagementDisabled(true);
  setStatus("백업 파일을 가져오는 중입니다.", "neutral");

  try {
    const rawText = await file.text();
    const backup = JSON.parse(rawText);
    const response = await request("IMPORT_BACKUP", { backup });

    await loadPopupData();

    const skippedSuffix = response.skippedCount
      ? ` ${response.skippedCount}개 항목은 건너뛰었습니다.`
      : "";

    setStatus(
      `${response.importedCount}개 페이지를 반영했습니다.${skippedSuffix}`,
      "success"
    );
  } catch (error) {
    setStatus(error instanceof Error ? error.message : String(error), "error");
  } finally {
    elements.backupFileInput.value = "";
    setDataManagementDisabled(false);
  }
}

async function clearAllPages() {
  const confirmed = window.confirm("저장된 모든 요약, 밑줄, 메모를 삭제하시겠습니까?");

  if (!confirmed) {
    return;
  }

  setDataManagementDisabled(true);
  setStatus("저장된 데이터를 삭제하는 중입니다.", "neutral");

  try {
    const response = await request("CLEAR_ALL_PAGES");
    await loadPopupData();
    setStatus(`${response.clearedCount}개 페이지 데이터를 삭제했습니다.`, "success");
  } catch (error) {
    setStatus(error instanceof Error ? error.message : String(error), "error");
  } finally {
    setDataManagementDisabled(false);
  }
}

elements.saveSummaryButton.addEventListener("click", saveSummary);

elements.exportBackupButton.addEventListener("click", exportBackup);

elements.importBackupButton.addEventListener("click", () => {
  elements.backupFileInput.value = "";
  elements.backupFileInput.click();
});

elements.clearAllDataButton.addEventListener("click", clearAllPages);

elements.backupFileInput.addEventListener("change", async (event) => {
  const target = event.target;

  if (!(target instanceof HTMLInputElement) || !target.files?.[0]) {
    return;
  }

  await importBackupFile(target.files[0]);
});

elements.savedPagesSearchInput.addEventListener("input", (event) => {
  const target = event.target;

  if (!(target instanceof HTMLInputElement)) {
    return;
  }

  state.savedPagesQuery = target.value;
  renderSavedPages();
});

elements.highlightsList.addEventListener("click", async (event) => {
  const target = event.target;

  if (!(target instanceof HTMLElement)) {
    return;
  }

  const card = target.closest("[data-highlight-id]");

  if (!(card instanceof HTMLElement)) {
    return;
  }

  const highlightId = card.dataset.highlightId;
  const memoInput = card.querySelector('[data-role="memo"]');

  if (!highlightId || !(memoInput instanceof HTMLTextAreaElement)) {
    return;
  }

  const action = target.dataset.action;

  if (action === "save-memo") {
    await saveMemo(highlightId, memoInput.value);
  }

  if (action === "delete-highlight") {
    await deleteHighlight(highlightId);
  }
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local" || !changes["linklog.pages"]) {
    return;
  }

  loadPopupData().catch((error) => {
    setStatus(error instanceof Error ? error.message : String(error), "error");
  });
});

loadPopupData()
  .then(() => {
    if (!elements.statusMessage.hidden && elements.statusMessage.dataset.tone === "neutral") {
      return;
    }

    setStatus("", "neutral");
  })
  .catch((error) => {
    setStatus(error instanceof Error ? error.message : String(error), "error");
  });
