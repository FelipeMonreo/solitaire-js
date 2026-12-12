# Noir Solitaire

A black-and-gold Solitaire game built with HTML, CSS, and vanilla JavaScript. Play through ten increasingly restrictive levels, then unlock **Endless play** with a fixed, moderate rule set. The interface is in Romanian.

The game runs locally with no build step, framework, account, or runtime dependency.

## Live demo

**Placeholder:** Add the public demo URL here after deployment.

## Screenshots

![Noir Solitaire with its black-and-gold card backs, felt table, campaign dashboard, and ten-level progress track](docs/screenshots/gameplay.png)

**Additional screenshot placeholder:** Add an in-progress game or winning-screen capture to `docs/screenshots/` and link it here.

## Features

- A shuffled 52-card deck, seven tableau columns, and draw-one stock.
- Original black-and-gold card-back artwork, ivory card faces, and a textured felt table.
- Animated shuffle, staggered one-by-one dealing, card movement, automatic reveals, and return of rejected moves.
- Standard descending, alternating-color tableau sequences and ascending, same-suit foundations.
- Single-click placement, with legal foundations preferred over tableau columns; dragging remains available to choose a destination. Face-up cards also support Enter and Space.
- Automatic finishing from 42 foundation cards (about 81%) when all tableau cards are revealed and a complete legal sequence fits the remaining move and recycling allowances.
- Moving valid stacks and returning the top foundation card to the tableau.
- Ten campaign levels with a total score ceiling of **15,000 points**.
- Increasing limits on moves, stock recycling, and invalid placements.
- A congratulatory screen after each win and an **Endless play** button after level ten.
- Endless rounds with constant difficulty and scoring separate from the campaign.
- Saved campaign progress and personal best scores in browser local storage.
- A move counter, timer, recycling allowance, mistake counter, and campaign progress track.
- Horizontal scrolling within the table on narrow screens, native dialogs, and reduced-motion support.

## Local setup

Open `Solitaire-site.html` in a modern browser, or start a local server from the project directory with Python 3:

```sh
python -m http.server 8000 --bind 127.0.0.1
```

Open [the local game](http://127.0.0.1:8000/Solitaire-site.html). Stop the server with `Ctrl+C`.

Keep `Assets` alongside the HTML file and preserve path capitalization. Fonts, artwork, and game logic are all local; playing does not require external API calls.

## How to play

1. Click **Pachet** to draw one card. An empty stock can recycle the waste while the level has recycling passes left.
2. Click a face-up card to move it to a valid foundation or tableau column. Valid descending sequences can move together. Drag instead to choose a specific destination: tableau cards must alternate colors and descend by one rank. Enter or Space also activates a focused card.
3. An empty tableau column accepts a king or a sequence beginning with a king.
4. Start a foundation with an ace, then build to king in the same suit. Slot symbols are decorative: any ace may start any empty foundation.
5. Place all 52 cards in the foundations to complete the level.

**Restart** replays the same deal and resets the round counters. **Joc nou** creates a fresh deal at the current level. Both replay the shuffle and dealing animation. Completed levels and banked campaign points are preserved.

A successful card move, a stock draw, or a stock recycling pass counts as one move. Dropping onto an invalid, different pile counts as one mistake. Clicking without a legal destination, dropping outside the piles, returning to the source pile, or canceling a drag does not count as a mistake. At level ten, the first invalid placement loses the round. Clicking a card already in a foundation leaves it in place; drag it to the tableau when needed.

Once at least 42 of the 52 cards are in foundations, the game checks for a legal automatic finish. It first simulates the remaining sequence, including any stock draws or recycling passes, without moving real cards. It begins only when all tableau cards are face up, the entire finish is legal, and the level's allowances are sufficient. Each animated step consumes the normal move allowance; the same win and scoring rules apply. If the check fails, play continues manually.

The round also ends when its move allowance is exhausted or when there are no legal actions and no available stock or recycling pass. A win on the last allowed move still counts as a win. You can retry the same deal or request a fresh deal after losing.

## Campaign and difficulty

| Level | Name | Moves | Recycling passes | Mistakes until loss |
| --- | --- | ---: | ---: | ---: |
| 1 | Prima mână | Unlimited | Unlimited | Unlimited |
| 2 | Ritmul mesei | 240 | 6 | 12 |
| 3 | Privirea atentă | 220 | 5 | 10 |
| 4 | Arta răbdării | 200 | 4 | 8 |
| 5 | Echilibrul fin | 180 | 3 | 6 |
| 6 | Firul de aur | 165 | 2 | 5 |
| 7 | Fără ezitare | 150 | 2 | 4 |
| 8 | Marginea nopții | 135 | 1 | 3 |
| 9 | Ultimul răgaz | 120 | 1 | 2 |
| 10 | Mâna perfectă | 110 | 0 | 1 |
| Endless | Constant difficulty | 180 | 3 | 6 |

Difficulty is implemented through these real constraints. Deals use a Fisher–Yates shuffle; they are not checked by a solvability solver. Some deals cannot be won, and the game does not claim a measured win probability or identify strategically losing legal moves. An invalid placement means a move that breaks the placement rules.

After level ten, Endless keeps the same limits for every new round. Campaign points remain capped at 15,000; Endless has a separate, uncapped session total.

### Scoring

Each completed level awards **1,000 foundation points** plus a performance bonus of up to **500**:

```text
bonus = max(0, 500 - mistakes × 75 - recycling passes × 40 - max(0, moves - 100) × 4)
```

Ten perfect results give `10 × 1,500 = 15,000` points. Points shown for a partial board are provisional; only a victory banks the reward. A completed level cannot award its campaign reward twice. Endless rewards use the same formula and contribute only to the Endless total.

### Saved progress

The browser stores completed campaign levels, banked campaign points, and best scores under `noir-solitaire.v1`. Refreshing resumes at the next earned level; a completed campaign restores the completion screen. A current deal, timer, and unfinished Endless session are kept in memory only. If browser storage is unavailable, the game still works within the current session.

## Tech stack and structure

| Technology | Purpose |
| --- | --- |
| HTML5 and native dialogs | Game areas, controls, instructions, and result screens |
| CSS3 | Responsive layout, felt texture, card faces, and gold details |
| Vanilla JavaScript and Pointer Events | Card rules, drag interactions, limits, and progression |
| Web Animations API | Shuffle, staggered deal, card flights, and reveals |
| Local Storage | Completed levels and best scores |
| WebP and SVG | Local card-back artwork and favicon |
| Node.js built-in test runner | Optional regression checks with no npm packages |

```text
.
├── Solitaire-site.html
├── Assets/
│   ├── style.css
│   ├── script.js               # Gameplay, animations, and interface
│   ├── progression.js          # Level rules, scoring, and saved profile
│   ├── card-back.webp
│   └── favicon.svg
├── docs/
│   ├── visual-direction.md     # Artwork provenance and generation prompt
│   └── screenshots/gameplay.png
├── tests/
│   ├── browser.cjs             # Temporary local Chromium test helper
│   ├── game.test.cjs
│   └── progression.test.cjs
├── .gitignore
└── README.md
```

The card-back ornament was generated for this project and optimized to a 97 KB WebP asset. See [visual direction and asset provenance](docs/visual-direction.md).

## Verification

There is no build step. Check JavaScript syntax with Node.js:

```sh
node --check Assets/script.js
node --check Assets/progression.js
```

Run all checks with Node.js 22 or later and a locally installed Chrome, Edge, or Chromium:

```sh
node --test tests/*.test.cjs
```

The test helper discovers common browser installations. If needed, set `BROWSER_PATH` to an installed browser executable. In PowerShell:

```powershell
$env:BROWSER_PATH = 'C:\path\to\chrome.exe'
node --test tests/*.test.cjs
```

In a restricted environment that prevents Chromium's renderer sandbox from starting, set `BROWSER_NO_SANDBOX=1` for the local test run. The helper serves only game assets on a temporary loopback server and uses a disposable browser profile. Functional checks use reduced motion; a separate check runs the actual animations.

The checks cover the original card rules, invalid and interrupted drags, single-click and keyboard moves, card overlap and visible indices, stable gold button styling through level transitions, stock order and recycling, restarts, wins, campaign advancement, score limits and duplicate rewards, final-move wins, level-ten failure, locked Endless, constant Endless rules, persistence, invalid storage, narrow-screen overflow, and real animation/input locking. Automatic-finish checks cover its threshold, stock draws, recycling limits, hidden cards, move budgets, and exact-limit victories.

Verified with Node.js 24 and headless Chromium on Windows. Firefox, Safari, physical touch devices, full keyboard operation, and a complete campaign played through naturally have not been verified. Progression and victory checks use prepared boards. Difficulty values are an initial tuning and may need adjustment based on playtesting.
