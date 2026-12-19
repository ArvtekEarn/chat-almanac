# Live shared-chat fixtures (19 Dec 2026)

Public shared conversations, found through GitHub issue search, loaded without login in Chromium for Testing 156
(Playwright, `--headless=new`, 9 s after DOM ready), then cut down with `tools/sanitize_snapshot.mjs` (scripts, styles,
SVG, comments, attributes over 2 KB removed; first 2–6 turns kept; author names in screen-reader labels and the "Shared by" notice → "User").

| File | Source | Kept |
|---|---|---|
| chatgpt-share-code.html | chatgpt.com/share/6b22e5b4-2a58-83ed-91be-4444a5280c13 | 4 of 20 turns; plain + json code blocks |
| chatgpt-share-design.html | chatgpt.com/share/6b207707-bd50-83ee-ba74-c7b28e94bc05 | 4 of 10; headings, table, images, badges |
| chatgpt-share-interview.html | chatgpt.com/share/6b23b7ac-52d4-83ec-a1e5-201da756c0f9 | 4 of 10 |
| claude-share-lock.html | claude.ai/share/39946df9-7dda-4cd7-9cc3-209f0ff742a2 | 6 of 16; tool-status rows |
| claude-share-audit.html | claude.ai/share/02b3f86f-32f8-4fb3-9d16-50ed4373710c | 2 of 2; table |
| claude-share-code.html | claude.ai/share/769f5a96-b558-4401-a92c-09876cc39bc5 | 4 of 10; bash code blocks |
| gemini-share-rfid.html | gemini.google.com/share/0d59863c1d9d | 3 of 50 turns; citations |
| gemini-share-code.html | g.co/gemini/share/8c88c9c5dc15 | 1 of 1; javascript code blocks |
| gemini-share-deep-research.html | gemini.google.com/share/0b09db8d5195 | Deep Research report (no turns) |

## What the live markup looks like, and what differs from the logged-in app

| Site | Same in shared page and app (as far as we can tell) | Differs / unverified in the app |
|---|---|---|
| ChatGPT | Dec 2026 layout everywhere on shared pages: atomic class names (`x1abc…`), turns are `<li data-message-role="user\|assistant">`, answer in `[data-assistant-markdown-root]`, prompt in `[data-user-message-copy]`, code `<pre><code data-code-language>`, ARIA label `h4[aria-label="You said:"]`. **No** `data-message-author-role`, `.markdown`, `data-turn` or `conversation-turn` any more: why 0.1.0 read nothing on logged-in ChatGPT. | App sidebar title link (`nav a[href$="/c/<id>"]`) unverified; `document.title` is the chat title on shares. |
| Claude | `[data-testid="user-message"]` unchanged. Answers: `[data-testid="assistant-message"]` + `data-cds="AssistantMessage"`, text in `.standard-markdown`; `.font-claude-response` **absent on shares**. Tool runs = `[data-cds="TurnStatus"][data-find-omitted]`. Code: `[role=group][aria-label="bash code"]` wrapping a label div + `pre > code.language-bash` (2 variants seen). | Title: app has `document.title` "<title> - Claude"; shares say only "Claude" and put the title in `<h1>`. Whether the app still has `.font-claude-response` is unknown: 0.1.0 may have saved **only the prompts** on Claude. |
| Gemini | `<user-query>` with `.query-text-line` per line, answer in `<message-content> .markdown`, `code-block` with `pre code.language-x[data-code-language]`, header label `.code-block-decoration`, citations `source-footnote` / `sources-carousel-inline`. | Shares have **no `<model-response>`** (only `<response-container>`); the app has it. Title: app = selected item in side list; share = `h1.headline`. Deep Research and Canvas shares have no turns (Canvas: nothing to read). |

Pages that could not be used: 12 Claude shares answered with a Cloudflare check ("Just a moment…") after the first
page of a browser session (not bypassed); 7 Gemini links were Canvas shares or dead ("Link doesn't exist");
1 ChatGPT share was deleted ("Not found").
