# LinkLog

LinkLog is a Chrome Extension MVP for saving page summaries, highlights, and notes by URL, then restoring them when the same page is visited again.

## Product Definition

`LinkLog` stores a user's summary, highlights, and notes for each web page URL and shows them again automatically on revisit.

The original project brief is documented in [docs/project-brief.md](/C:/Users/user/Desktop/LinkLog/docs/project-brief.md).
Project guardrails and anti-goals are documented in [PROJECT_HARNESS.md](/C:/Users/user/Desktop/LinkLog/PROJECT_HARNESS.md).

## Baseline Setup

This repository is intentionally set up as a no-build MVP.

- `extension/`: loadable Chrome Extension source
- `scripts/check-extension.js`: local validation script
- `package.json`: project metadata and check command
- `.editorconfig`: shared formatting baseline
- `.gitignore`: common local artifact exclusions

## Project Structure

```text
.
├─ docs/
│  └─ project-brief.md
├─ extension/
│  ├─ assets/
│  │  ├─ README.md
│  │  └─ icons/
│  │     └─ README.md
│  ├─ background/
│  │  └─ index.js
│  ├─ content/
│  │  └─ index.js
│  ├─ popup/
│  │  ├─ index.html
│  │  ├─ index.js
│  │  └─ styles.css
│  └─ manifest.json
├─ scripts/
│  └─ check-extension.js
├─ .editorconfig
├─ .gitignore
├─ package.json
└─ README.md
```

## Current MVP Scope

- Save a summary for the current page
- Save the page title and normalized URL
- Select text on the page and store it as a highlight
- Restore saved highlights when the same page is opened again
- View highlights in the popup and store memo text for each one
- Browse saved pages inside the popup
- Search saved pages by title, URL, and summary
- Export local data as a JSON backup, import it again, and clear all saved pages
- Store all data locally with `chrome.storage.local`

## Commands

```bash
npm run check
```

The check command validates:

- `manifest.json` structure
- required extension entry files
- JavaScript syntax for manifest-linked background, content, and popup files

## How To Run

1. Open `chrome://extensions`
2. Turn on `Developer mode`
3. Click `Load unpacked`
4. Select `C:\Users\user\Desktop\LinkLog\extension`

## Current Behavior

- The popup shows the active tab title, URL, summary field, and saved highlights
- Text selection inside a page opens a floating save action
- Highlights are restored on revisit using stored offsets with a text-match fallback
- Each highlight can store a short memo in the popup
- Every restored highlight shows an inline memo action on the page
- Clicking a memo action opens an in-page editor to add, update, or clear the note
- The same in-page editor can delete the highlight itself
- A floating in-page navigator lists highlights and jumps to the selected passage
- The navigator can filter to memo-only highlights
- The popup lists saved pages and supports keyword search
- The popup can export all saved data to JSON, import a backup file, and clear local records
- Empty page records are removed automatically when both summary and highlights are cleared

## Storage Shape

```json
{
  "url": "https://example.com/article",
  "title": "AI coding reality",
  "summary": "AI is strong at code generation but weaker at complex problem solving.",
  "highlights": [
    {
      "id": "uuid",
      "text": "Code generation and problem solving are different.",
      "exactText": "Code generation and problem solving are different.",
      "memo": "Good angle for a video topic",
      "createdAt": "2026-04-29T03:00:00.000Z",
      "startOffset": 1024,
      "endOffset": 1069,
      "occurrenceIndex": 0
    }
  ],
  "updatedAt": "2026-04-29T03:00:00.000Z"
}
```

## Next Steps

- Add sync storage with Supabase or Firebase
- Add AI summary generation
