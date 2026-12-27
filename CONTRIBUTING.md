# Contributing to Dodo Games

Bug fixes, new games and better versions of existing games are all welcome.

1. Fork the repository and create a branch.
2. Run `npm install`, then `npm run dev`.
3. Make your change and look at it in the browser, on a phone-sized window too.
4. Run `npm run check`. If you changed a game, also run `npm run game -- <slug>`.
5. Open a pull request that says what changed. A screenshot or short clip helps.

There is no preview site for pull requests. Reviewers run `npm run build && npm run preview`.

## Adding a game

Add an entry to `src/manifest.ts` first. The hub card, page title, link preview, structured data and sitemap all come from it. Then pick one of two ways.

### A 3D game on the shared engine

`src/games/dodo-dash/` (real-time) and `src/games/token-match-dodo/` (turn-based) are good ones to copy from. You need:

| File                           | Contents                                                                                      |
| ------------------------------ | --------------------------------------------------------------------------------------------- |
| `<slug>/index.html`            | Copy `dodo-dash/index.html` and change the script path                                        |
| `src/games/<slug>/sim.ts`      | The rules. Plain data in, events out. No DOM, no Three.js, no `Math.random`                   |
| `src/games/<slug>/sim.test.ts` | Tests for scoring, difficulty, winning and losing                                             |
| `src/games/<slug>/view.ts`     | The 3D scene                                                                                  |
| `src/games/<slug>/main.ts`     | Calls `runGame` with the rules, the view, the menu text and the controls                      |
| `tests/e2e/pilots/<slug>.ts`   | Plays your game with real key, mouse and touch input, so the shared browser tests can test it |

Finish with `npm run pictures -- <slug>`, which takes the card picture and the link preview and films the footage for the arcade machine on the hub. Pick its moment in `MOMENTS` in `scripts/pictures.ts` first. Filming needs [ffmpeg](https://ffmpeg.org).

The engine takes care of pausing, the start and game-over screens, saving best scores, sound on and off, analytics, reduced motion and older browsers.

### A self-contained HTML game

Put the finished files in `public/<slug>/`, with an `index.html`. They are copied to the site unchanged, so the game must bring everything it needs: no files from other folders and nothing from a CDN. Set its title, description and link-preview tags in its own `index.html`. Add the two pictures `public/assets/images/<slug>.webp` (960x504, under 100 KB) and `public/assets/images/<slug>-og.jpg` (1200x630), and `public/assets/loops/<slug>.mp4` (960x540, six seconds without sound, H.264, under 1 MB).

## What makes a good Dodo game

- It is about payments, and it is funny about it.
- You understand it within five seconds and want one more go after losing.
- It works with a keyboard and with a thumb.
- It runs at 60 frames a second on an ordinary laptop.

## Please do not change

These are already in use outside this repository:

- a game's `slug` (its URL) and `gameName` (its name in analytics)
- the names of saved values in the browser, because players would lose their scores
- the order of API Wordle's word list, because it decides the daily word

## Questions

Open an issue, or ask on [Discord](https://discord.gg/bYqAp4ayYh).
