# Chat Almanac (idea #113)

Private, local library for ChatGPT, Claude and Gemini chats: one search box, folders, tags, Markdown/ZIP export.
Chrome MV3 + Firefox build. v0.1.0, private, not published. See `SPEC.md` (what is verified and what is not) and
`store/STORE.md` (listing kit).

    npm install                 # once: linkedom for the node tests
    node --test tests/          # 14 unit tests
    python3 tests/e2e.py        # real Chrome for Testing (CHROME=... ; default ~/.cache/cft/chrome-linux64/chrome)
    ./build.sh                  # dist/chat-almanac-0.1.0.zip, dist/chat-almanac-firefox-0.1.0.zip
    python3 tools/store_shots.py  # store/ screenshots from the real extension

Load unpacked: chrome://extensions → Developer mode → Load unpacked → `extension/`.
