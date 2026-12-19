"""Writes tests/fixtures/demo-backup.json: invented sample chats (for the e2e import test and the store screenshots)."""
import json, sys, time
now = int(time.time() * 1000); day = 86400000
F = [{"id": "f-work", "name": "Work"}, {"id": "f-home", "name": "Home"}, {"id": "f-learn", "name": "Learning"}]
C = [
 ("chatgpt", "Sourdough hydration math", "f-home", ["recipes"], "I have 500 g flour and 350 g water. What is the hydration?", "Hydration is water ÷ flour: 350 / 500 = **70 %**, a classic country loaf."),
 ("claude", "Rust lifetimes explained", "f-learn", ["rust", "code"], "Why does my function need 'a here?", "Because the return value borrows from an argument; the compiler needs to know which one."),
 ("gemini", "Weekend in Ghent with kids", "f-home", ["travel"], "Plan a weekend in Ghent with two kids", "Saturday: Gravensteen castle, boat tour on the Leie. Sunday: market, then a waffle."),
 ("claude", "Quarterly report outline", "f-work", ["writing"], "Draft an outline for the Q4 report", "1. Highlights 2. Numbers 3. Risks 4. Next quarter. Keep the summary to half a page."),
 ("chatgpt", "Regex for Belgian postcodes", "f-learn", ["code"], "Regex for a Belgian postcode?", "Use `^[1-9]\\d{3}$`: four digits, not starting with 0."),
 ("gemini", "Compare two phone plans", None, [], "Which plan is cheaper for 20 GB a month?", "Plan B: €15 for 25 GB beats plan A's €18 for 20 GB."),
 ("chatgpt", "Birthday party games for 8-year-olds", "f-home", ["kids"], "Ideas for indoor party games, age 8", "Treasure hunt with riddles, musical statues, a paper-plane contest."),
 ("claude", "Explain CRDTs simply", "f-learn", ["code", "sync"], "Explain CRDTs like I'm busy", "Data types that merge without conflicts: every copy can change, and all copies end up the same."),
 ("chatgpt", "Cover letter tone check", "f-work", ["writing"], "Is this cover letter too formal?", "A little: shorten the first paragraph and say what you did, with one number."),
 ("gemini", "Houseplants that survive low light", "f-home", [], "Plants for a dark corner?", "ZZ plant, snake plant, pothos: water every two to three weeks."),
 ("claude", "SQL window functions cheat sheet", "f-learn", ["code", "sql"], "Give me a window functions cheat sheet", "ROW_NUMBER, RANK, LAG/LEAD, SUM() OVER (PARTITION BY … ORDER BY …)."),
 ("chatgpt", "Meal plan for a busy week", None, ["recipes"], "Five quick dinners, under 30 minutes", "Stir-fry, shakshuka, pasta e fagioli, sheet-pan chicken, lentil soup."),
]
chats = []
for i, (a, t, f, tags, q, r) in enumerate(C):
    cid = f"demo{i:04d}-0000-4000-8000-000000000000"
    url = {"chatgpt": f"https://chatgpt.com/c/{cid}", "claude": f"https://claude.ai/chat/{cid}", "gemini": f"https://gemini.google.com/app/{cid[:16].replace('-', '0')}"}[a]
    chats.append({"id": f"{a}:{cid}", "assistant": a, "convId": cid, "url": url, "title": t, "messages": [{"role": "user", "text": q}, {"role": "assistant", "text": r}],
                  "created": now - (i + 1) * day * 2, "updated": now - i * day * 1.3, "folder": f, "tags": tags, "source": "page"})
json.dump({"app": "chat-almanac", "version": 1, "exported": "2026-12-19T00:00:00Z", "folders": F, "chats": chats}, open(sys.argv[1], "w"), ensure_ascii=False, indent=1)
