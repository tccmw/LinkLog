const STORAGE_KEY = "linklog.pages";
const BACKUP_SOURCE = "LinkLog";
const BACKUP_SCHEMA_VERSION = 1;

function normalizeUrl(rawUrl) {
  const url = new URL(rawUrl);
  url.hash = "";
  return url.toString();
}

function nowIso() {
  return new Date().toISOString();
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function createEmptyPage(url, title = "") {
  return {
    url,
    title,
    summary: "",
    highlights: [],
    updatedAt: nowIso()
  };
}

function hasStoredContent(page) {
  const summary = String(page?.summary ?? "").trim();
  const highlightCount = Array.isArray(page?.highlights) ? page.highlights.length : 0;
  return Boolean(summary || highlightCount > 0);
}

function toSavedPageItem(page) {
  return {
    url: page.url,
    title: page.title || "Untitled page",
    summary: page.summary || "",
    highlightCount: Array.isArray(page.highlights) ? page.highlights.length : 0,
    updatedAt: page.updatedAt || null
  };
}

function sortByUpdatedAtDesc(items) {
  return [...items].sort((left, right) => {
    const leftTime = Date.parse(left.updatedAt || 0);
    const rightTime = Date.parse(right.updatedAt || 0);
    return rightTime - leftTime;
  });
}

function asIsoOrNow(value) {
  const time = Date.parse(value);
  return Number.isNaN(time) ? nowIso() : new Date(time).toISOString();
}

async function getPages() {
  const result = await chrome.storage.local.get(STORAGE_KEY);
  return result[STORAGE_KEY] ?? {};
}

async function setPages(pages) {
  await chrome.storage.local.set({ [STORAGE_KEY]: pages });
}

async function getPage(url, title = "") {
  const key = normalizeUrl(url);
  const pages = await getPages();
  const page = pages[key] ? clone(pages[key]) : createEmptyPage(key, title);

  if (title) {
    page.title = title;
  }

  return page;
}

async function listSavedPages() {
  const pages = await getPages();

  return sortByUpdatedAtDesc(
    Object.values(pages)
      .map((page) => clone(page))
      .filter((page) => hasStoredContent(page))
      .map((page) => toSavedPageItem(page))
  );
}

async function mutatePage(url, title, updater) {
  const key = normalizeUrl(url);
  const pages = await getPages();
  const page = pages[key] ? clone(pages[key]) : createEmptyPage(key, title);

  if (title) {
    page.title = title;
  }

  const nextPage = updater(page) ?? page;
  nextPage.url = key;
  nextPage.updatedAt = nowIso();

  if (hasStoredContent(nextPage)) {
    pages[key] = nextPage;
  } else {
    delete pages[key];
  }

  await setPages(pages);
  await broadcastPageUpdate(nextPage);

  return nextPage;
}

function sanitizeHighlight(highlight) {
  const text = String(highlight.text ?? "").trim();
  const exactText = String(highlight.exactText ?? text);

  if (!text || !exactText) {
    throw new Error("Highlight text is required.");
  }

  const startOffset = Number.isFinite(highlight.startOffset) ? highlight.startOffset : null;
  const endOffset = Number.isFinite(highlight.endOffset) ? highlight.endOffset : null;
  const occurrenceIndex = Number.isFinite(highlight.occurrenceIndex) ? highlight.occurrenceIndex : 0;

  return {
    id: highlight.id || crypto.randomUUID(),
    text,
    exactText,
    memo: typeof highlight.memo === "string" ? highlight.memo : "",
    createdAt: asIsoOrNow(highlight.createdAt),
    startOffset,
    endOffset,
    occurrenceIndex
  };
}

function dedupeHighlights(highlights) {
  const seen = new Set();

  return highlights.filter((highlight) => {
    const key = [
      highlight.text,
      highlight.exactText,
      highlight.startOffset ?? "",
      highlight.endOffset ?? "",
      highlight.occurrenceIndex ?? 0
    ].join("::");

    if (seen.has(key)) {
      return false;
    }

    seen.add(key);
    return true;
  });
}

function sanitizePage(rawPage, fallbackUrl = "") {
  const candidateUrl = String(rawPage?.url ?? fallbackUrl).trim();

  if (!candidateUrl) {
    return null;
  }

  let normalizedUrl;

  try {
    normalizedUrl = normalizeUrl(candidateUrl);
  } catch (_error) {
    return null;
  }

  const highlights = Array.isArray(rawPage?.highlights)
    ? dedupeHighlights(
      rawPage.highlights
        .map((highlight) => {
          try {
            return sanitizeHighlight(highlight);
          } catch (_error) {
            return null;
          }
        })
        .filter(Boolean)
    )
    : [];

  const page = {
    url: normalizedUrl,
    title: typeof rawPage?.title === "string" ? rawPage.title : "",
    summary: String(rawPage?.summary ?? "").trim(),
    highlights,
    updatedAt: asIsoOrNow(rawPage?.updatedAt)
  };

  return hasStoredContent(page) ? page : null;
}

function toBackupPayload(pageMap) {
  const pages = sortByUpdatedAtDesc(
    Object.values(pageMap)
      .map((page) => sanitizePage(page))
      .filter(Boolean)
  );

  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    source: BACKUP_SOURCE,
    exportedAt: nowIso(),
    pageCount: pages.length,
    pages
  };
}

function getImportEntries(backup) {
  if (!backup || typeof backup !== "object" || Array.isArray(backup)) {
    throw new Error("Backup format is invalid.");
  }

  if (!Array.isArray(backup.pages)) {
    throw new Error("Backup file must include a pages array.");
  }

  return backup.pages;
}

function chooseNewerPage(currentPage, nextPage) {
  if (!currentPage) {
    return nextPage;
  }

  const currentTime = Date.parse(currentPage.updatedAt || 0);
  const nextTime = Date.parse(nextPage.updatedAt || 0);

  if (Number.isNaN(currentTime)) {
    return nextPage;
  }

  if (Number.isNaN(nextTime)) {
    return currentPage;
  }

  return nextTime >= currentTime ? nextPage : currentPage;
}

async function broadcastPageUpdate(page) {
  const tabs = await chrome.tabs.query({});

  await Promise.all(
    tabs.map(async (tab) => {
      if (!tab.id || !tab.url) {
        return;
      }

      try {
        if (normalizeUrl(tab.url) !== page.url) {
          return;
        }
      } catch (_error) {
        return;
      }

      try {
        await chrome.tabs.sendMessage(tab.id, {
          type: "PAGE_DATA_UPDATED",
          payload: { page }
        });
      } catch (_error) {
        // Ignore tabs without an active content script receiver.
      }
    })
  );
}

async function handleGetPageData(payload) {
  const page = await getPage(payload.url, payload.title);
  return { page };
}

async function handleListSavedPages() {
  const pages = await listSavedPages();
  return { pages };
}

async function handleSaveSummary(payload) {
  const page = await mutatePage(payload.url, payload.title, (draft) => {
    draft.summary = String(payload.summary ?? "").trim();
    return draft;
  });

  return { page };
}

async function handleSaveHighlight(payload) {
  const highlight = sanitizeHighlight(payload.highlight ?? {});
  let created = true;

  const page = await mutatePage(payload.url, payload.title, (draft) => {
    const duplicate = draft.highlights.find((item) => {
      return (
        item.text === highlight.text &&
        item.exactText === highlight.exactText &&
        item.startOffset === highlight.startOffset &&
        item.endOffset === highlight.endOffset
      );
    });

    if (duplicate) {
      created = false;
      return draft;
    }

    draft.highlights.push(highlight);
    return draft;
  });

  return { page, created };
}

async function handleUpdateHighlightMemo(payload) {
  const memo = String(payload.memo ?? "");

  const page = await mutatePage(payload.url, payload.title, (draft) => {
    draft.highlights = draft.highlights.map((highlight) => {
      if (highlight.id !== payload.highlightId) {
        return highlight;
      }

      return {
        ...highlight,
        memo
      };
    });

    return draft;
  });

  return { page };
}

async function handleDeleteHighlight(payload) {
  const page = await mutatePage(payload.url, payload.title, (draft) => {
    draft.highlights = draft.highlights.filter((highlight) => highlight.id !== payload.highlightId);
    return draft;
  });

  return { page };
}

async function handleExportBackup() {
  const pages = await getPages();
  return {
    backup: toBackupPayload(pages)
  };
}

async function handleImportBackup(payload) {
  const entries = getImportEntries(payload?.backup);
  const currentPages = await getPages();
  const nextPages = { ...currentPages };
  const changedPages = [];
  let importedCount = 0;
  let skippedCount = 0;

  entries.forEach((entry) => {
    const page = sanitizePage(entry);

    if (!page) {
      skippedCount += 1;
      return;
    }

    const chosenPage = chooseNewerPage(nextPages[page.url], page);
    const previousSerialized = JSON.stringify(nextPages[page.url] ?? null);
    const nextSerialized = JSON.stringify(chosenPage);

    if (previousSerialized === nextSerialized) {
      return;
    }

    nextPages[page.url] = chosenPage;
    changedPages.push(chosenPage);
    importedCount += 1;
  });

  await setPages(nextPages);
  await Promise.all(changedPages.map((page) => broadcastPageUpdate(page)));

  return {
    importedCount,
    skippedCount,
    pageCount: Object.keys(nextPages).length
  };
}

async function handleClearAllPages() {
  const currentPages = await getPages();
  const clearedPages = Object.values(currentPages)
    .map((page) => sanitizePage(page))
    .filter(Boolean);

  await setPages({});

  await Promise.all(
    clearedPages.map((page) => {
      return broadcastPageUpdate({
        ...createEmptyPage(page.url, page.title),
        updatedAt: nowIso()
      });
    })
  );

  return {
    clearedCount: clearedPages.length
  };
}

async function handleMessage(message) {
  switch (message?.type) {
    case "GET_PAGE_DATA":
      return handleGetPageData(message.payload ?? {});
    case "LIST_SAVED_PAGES":
      return handleListSavedPages();
    case "SAVE_SUMMARY":
      return handleSaveSummary(message.payload ?? {});
    case "SAVE_HIGHLIGHT":
      return handleSaveHighlight(message.payload ?? {});
    case "UPDATE_HIGHLIGHT_MEMO":
      return handleUpdateHighlightMemo(message.payload ?? {});
    case "DELETE_HIGHLIGHT":
      return handleDeleteHighlight(message.payload ?? {});
    case "EXPORT_BACKUP":
      return handleExportBackup();
    case "IMPORT_BACKUP":
      return handleImportBackup(message.payload ?? {});
    case "CLEAR_ALL_PAGES":
      return handleClearAllPages();
    default:
      throw new Error(`Unknown message type: ${message?.type ?? "undefined"}`);
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  const pages = await getPages();

  if (!pages || typeof pages !== "object" || Array.isArray(pages)) {
    await setPages({});
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  handleMessage(message)
    .then((result) => {
      sendResponse({ ok: true, ...result });
    })
    .catch((error) => {
      sendResponse({
        ok: false,
        error: error instanceof Error ? error.message : String(error)
      });
    });

  return true;
});
