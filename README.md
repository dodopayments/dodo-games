# Dodo Games

<p align="left">
  <a href="https://discord.gg/bYqAp4ayYh">
    <img src="https://img.shields.io/discord/1305511580854779984?label=Join%20Discord&logo=discord" alt="Join Discord" />
  </a>
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/license-GPLv3-blue.svg" alt="License: GPLv3" />
  </a>
</p>

Sixteen free 3D arcade games about payments, made by and for the Dodo Payments community. Procrastinate responsibly while building your empire of high scores.

**Play now:** [games.dodopayments.com](https://games.dodopayments.com)

## Games

| Game                                                                          | What you do                                                                                               |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| **[Flappy Dodo](https://games.dodopayments.com/flappy-dodo/)**                | Fly through a volatile market, avoid the red pipes of churn and keep your MRR up.                         |
| **[Gateway Defender](https://games.dodopayments.com/ddos-defense-dodo/)**     | Pop waves of DDoS bots before they reach the core. Spend credits on firewalls, honeypots and CDN shields. |
| **[Payment Invaders](https://games.dodopayments.com/payment-invaders-dodo/)** | Shoot down chargebacks, fraudsters and downtime bugs with 2FA lasers, KYC spread shots and PCI shields.   |
| **[Transaction Snake](https://games.dodopayments.com/snake-game-dodo/)**      | Grow your payment chain through the garden. Eat apples, dodge fraud voids.                                |
| **[Checkout Rush](https://games.dodopayments.com/checkout-rush-dodo/)**       | Match each customer to their payment type before the queue overflows.                                     |
| **[Dodo Dash](https://games.dodopayments.com/dodo-dash/)**                    | Run through a desert from day to night. Jump boulders, duck invoices, grab coins.                         |
| **[Merchant Hero](https://games.dodopayments.com/merchant-hero-dodo/)**       | Pilot through enemy waves and mini-bosses, and pick upgrades between rounds.                              |
| **[Fraud Whacker](https://games.dodopayments.com/fraud-whacker-dodo/)**       | Whack fraud bots and chargebacks, spare the legit payments, chain into frenzy.                            |
| **[Revenue 2048](https://games.dodopayments.com/revenue-2048-dodo/)**         | Merge revenue tiles from $1 to $1B and watch a skyline grow.                                              |
| **[Token Match](https://games.dodopayments.com/token-match-dodo/)**           | Flip cards to pair payment tokens across three ledger sizes.                                              |
| **[Dodo Pong](https://games.dodopayments.com/dodo-pong/)**                    | Rally payments past the AI processor to 11, on three difficulties.                                        |
| **[Firewall Breaker](https://games.dodopayments.com/firewall-breaker-dodo/)** | Smash nine firewall layouts and earn up to three stars on each.                                           |
| **[API Wordle](https://games.dodopayments.com/api-wordle-dodo/)**             | Guess the five-letter payment term in six tries. One daily word, or free play.                            |
| **[Ledger Blocks](https://games.dodopayments.com/ledger-blocks-dodo/)**       | Drop transaction blocks into the ledger and clear rows to settle batches.                                 |
| **[Currency Blitz](https://games.dodopayments.com/currency-blitz-dodo/)**     | Convert cash in your head at an airport exchange desk before the clock runs out. One daily challenge.     |
| **[Super Dodo](https://games.dodopayments.com/super-dodo/)**                  | Glide over rooftops, through a vault and above the clouds to bank the day's payments before the cut-off.  |

## Run it locally

You need Node 22.18 or newer.

```bash
npm install
npm run dev        # http://localhost:5173
```

| Command                      | What it does                                                                               |
| ---------------------------- | ------------------------------------------------------------------------------------------ |
| `npm run dev`                | Development server with hot reload                                                         |
| `npm run build`              | Production build into `dist/`                                                              |
| `npm run preview`            | Serves `dist/` the way Cloudflare Pages does, on port 4173                                 |
| `npm run check`              | Lint, types, unit tests and build. CI runs this on every pull request                      |
| `npm run test:e2e`           | Plays every game in a real browser. Run `npm run build` and `npx playwright install` first |
| `npm run game -- <slug>`     | All checks for one game                                                                    |
| `npm run pictures -- <slug>` | Retakes a game's card, link-preview picture and screen footage. Needs ffmpeg               |

The browser tests need a machine with a GPU, so they run locally and not in CI.

## How it works

- **TypeScript and Vite.** Every game is its own page, so each keeps its own URL and loads only its own code.
- **Three.js with WebGPU.** Browsers without WebGPU fall back to WebGL 2 on their own. All models are built in code and all sound is synthesised, so the games have no model, texture or audio files to download. The hub adds one typeface and a short clip of each game, loaded when its turn comes.
- **Rules apart from graphics.** `sim.ts` holds a game's rules as plain data, stepped 60 times a second. `view.ts` draws it. That is what lets the unit tests run without a browser and the browser tests play for real.

```
index.html              the hub
<slug>/index.html       one small page per game
src/manifest.ts         the list of games: titles, descriptions, genres
src/engine/             shared by all games: rendering, input, sound, HUD, saving
src/games/<slug>/       sim.ts (rules), view.ts (3D scene), main.ts (puts them together)
src/hub/                the arcade machine, search, filters and a few secrets
build/head-plugin.ts    writes titles, link previews, structured data and the sitemap from the manifest
public/                 copied as is
tests/e2e/              browser tests, with one pilot per game that plays it
```

Two URL options help with testing: `?renderer=webgl` forces the fallback and `?quality=low` (or `medium`, `high`) fixes the picture quality.

## Deploying

Every push to `main` deploys to [games.dodopayments.com](https://games.dodopayments.com). See [DEPLOYMENT.md](DEPLOYMENT.md).

## Contributing

Got a crazy game idea? Join our [Discord](https://discord.gg/bYqAp4ayYh) and tell us, or build it. [CONTRIBUTING.md](CONTRIBUTING.md) explains how to add a game.

## License

GPLv3. See [LICENSE](LICENSE). The hub's typeface is [Apfel Grotezk](https://collletttivo.it) by Luigi Gorlero and Collletttivo, under the [SIL Open Font License](https://scripts.sil.org/OFL).
