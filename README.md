# Chat Almanac

**One search box, folders, tags and Markdown export for your ChatGPT, Claude and Gemini chats. 100% local.**

Chat Almanac is a browser extension (Chrome, Edge, Firefox) that keeps a private copy of every conversation you open on
chatgpt.com, claude.ai and gemini.google.com, and gives you one library for all of them:

- Full-text search across all your AI chats, with filters by assistant, folder and tag
- The same folders and tags on all three assistants (drag and drop)
- Export one chat to `.md`, or a selection or everything as a `.zip` (one folder per folder), with YAML frontmatter
  (title, assistant, date, url, tags) that drops into Obsidian or Notion
- Import the official ChatGPT or Claude data export (`conversations.json`) to make your whole history searchable
- Backup and restore everything as one JSON file; pause saving per site
- Public shared chats you open (`/share/` links) are saved too
- Long ChatGPT chats: the saved chat grows as you scroll and never shrinks

**Privacy:** your chats are stored only in your browser (IndexedDB). No account, no server, no analytics, no network
request of its own. The extension reads only the conversation you have open on the four sites above.
Full policy: [site/index.html](site/index.html).

## Install

- Chrome: [Chat Almanac on the Chrome Web Store](https://chromewebstore.google.com/detail/ikajfncdmkcnoccaaihgkpnphjiadheb).
- Firefox: [Chat Almanac on Firefox Add-ons](https://addons.mozilla.org/firefox/addon/chat-almanac-for-ai-chats/).
- Edge Add-ons: not listed yet (the Chrome Web Store version installs in Edge).
- From source (Chrome or Edge): `chrome://extensions` (or `edge://extensions`) → Developer mode → **Load unpacked** → the `extension/` folder.
- From source (Firefox): run `./build.sh`, then `about:debugging` → This Firefox → **Load Temporary Add-on** → `dist/firefox/manifest.json`.

## Build and test

No bundler, no transpiler: the files in `extension/` are the files that ship.

    ./build.sh                  # dist/chat-almanac-<version>.zip (Chrome, Edge) and dist/chat-almanac-firefox-<version>.zip
    npm install                 # once: linkedom, for the node tests
    node --test tests/          # unit tests: parsers (incl. live page snapshots), search, merge, export, imports
    python3 tests/e2e.py        # the real extension in Chrome for Testing (needs playwright; CHROME=path/to/chrome)
    python3 tests/e2e_firefox.py [--live]  # the Firefox zip in real Firefox, as a temporary add-on (FIREFOX=..., CERTUTIL=...)

The Firefox build is the same code with a different manifest (`tools/firefox_manifest.mjs`: event page instead of a
service worker, sidebar instead of the side panel). `build.sh` needs `node` and `zip`.

## How it reads a chat

One parser per site in `extension/lib/parse-*.js`, using data attributes and ARIA first. When a site changes its page
and a chat can't be read, the toolbar icon shows a red **!** and the panel offers a report to copy (element counts only,
no chat text): please paste it into an issue.

## Licence

MIT. Not affiliated with OpenAI, Anthropic or Google. ChatGPT, Claude and Gemini are trademarks of their owners.
