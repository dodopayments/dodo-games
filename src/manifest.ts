/**
 * The one list of games. The hub, every page's <head>, the sitemap and the consistency test all read it.
 * `slug` is the public URL and `gameName` is the analytics name: neither may change once shipped.
 */
export type Genre = 'Action' | 'Arcade' | 'Puzzle' | 'Word';

export interface GameEntry {
  slug: string;
  /** Name on the hub card. */
  title: string;
  /** Name in the page title and structured data. */
  fullTitle: string;
  /** Frozen `game_name` sent to analytics. */
  gameName: string;
  /** One line on the hub card. */
  hook: string;
  genre: Genre;
  /** ISO date, drives the New badge. */
  released: string;
  description: string;
  social: string;
  keywords: string;
  schemaGenre: string[];
}

export const SITE = 'https://games.dodopayments.com';

export const GAMES = [
  {
    slug: 'flappy-dodo',
    title: 'Flappy Dodo',
    fullTitle: 'Flappy Dodo',
    gameName: 'Flappy Dodo',
    hook: 'Navigate the volatile market. Avoid the red pipes of churn.',
    genre: 'Arcade',
    released: '2025-11-25',
    description:
      'Flappy Dodo - Navigate the volatile market, avoid the red pipes of churn, and keep your MRR flying high. A 3D Flappy Bird-style arcade game by Dodo Payments.',
    social: 'Navigate the volatile market. Avoid the red pipes of churn. Keep your MRR flying high.',
    keywords: 'flappy dodo, flappy bird clone, free game, 3d browser game, arcade game, dodo games',
    schemaGenre: ['Arcade'],
  },
  {
    slug: 'ddos-defense-dodo',
    title: 'Gateway Defender',
    fullTitle: 'Gateway Defender Dodo',
    gameName: 'Gateway Defender Dodo',
    hook: 'Protect the server core from DDoS bots with firewalls and honeypots.',
    genre: 'Action',
    released: '2025-11-26',
    description:
      'Gateway Defender Dodo - Survive escalating waves of DDoS bots. Pop botnets, build overkill combos, and spend credits on firewalls, honeypots and CDN shields in this 3D wave-defense game by Dodo Payments.',
    social:
      'Survive escalating waves of DDoS bots. Pop botnets, build overkill combos, and deploy firewalls, honeypots and CDN shields.',
    keywords: 'ddos defense game, gateway defender, tower defense, wave defense, 3d browser game, dodo games',
    schemaGenre: ['Arcade', 'Tower Defense'],
  },
  {
    slug: 'payment-invaders-dodo',
    title: 'Payment Invaders',
    fullTitle: 'Payment Invaders',
    gameName: 'Payment Invaders',
    hook: 'Defend your gateway from chargebacks and fraudsters. Shoot them down!',
    genre: 'Action',
    released: '2025-11-26',
    description:
      'Payment Invaders - Defend your payment gateway from waves of chargebacks, fraudsters and downtime bugs. A 3D Space Invaders-style arcade game by Dodo Payments.',
    social:
      'Defend your payment gateway from chargebacks, fraudsters, and bugs. Shoot them down with 2FA, KYC Lasers and PCI Shields!',
    keywords: 'payment invaders, space invaders clone, arcade shooter, 3d browser game, dodo games',
    schemaGenre: ['Arcade', 'Shooter'],
  },
  {
    slug: 'snake-game-dodo',
    title: 'Transaction Snake',
    fullTitle: 'Transaction Snake',
    gameName: 'Transaction Snake',
    hook: 'Guide your payment chain through the garden. Dodge the fraud voids.',
    genre: 'Arcade',
    released: '2025-11-26',
    description:
      'Transaction Snake - Guide your payment chain through the grid, eat payment apples, dodge fraud voids, and power up with PCI shields. A 3D Snake game by Dodo Payments.',
    social:
      'Guide your payment chain through the grid. Eat payment apples, dodge fraud voids, power up with PCI shields.',
    keywords: 'snake game, transaction snake, classic snake, 3d browser game, dodo games',
    schemaGenre: ['Arcade', 'Strategy'],
  },
  {
    slug: 'checkout-rush-dodo',
    title: 'Checkout Rush',
    fullTitle: 'Checkout Rush',
    gameName: 'Checkout Rush',
    hook: 'Process payments before the queue overflows. Match types, build combos.',
    genre: 'Arcade',
    released: '2025-11-26',
    description:
      'Checkout Rush - Process as many customer payments as possible before the queue overflows. Match payment types, build combos, unlock UPI and Instant Settlement in this fast 3D arcade game.',
    social:
      'Process payments before the queue overflows! Match payment types, build combos, unlock Instant Settlement!',
    keywords: 'checkout rush, payment game, reaction game, 3d browser game, dodo games',
    schemaGenre: ['Arcade', 'Action'],
  },
  {
    slug: 'dodo-dash',
    title: 'Dodo Dash',
    fullTitle: 'Dodo Dash',
    gameName: 'Dodo Dash',
    hook: 'Run, Dodo, run! Jump the obstacles and dash through the desert.',
    genre: 'Arcade',
    released: '2025-11-28',
    description:
      'Dodo Dash - Run, jump, and dash through a living desert in this 3D endless runner. Duck flying invoices, hop chargeback boulders, grab coins, chase milestones, and set your high score!',
    social:
      'Run, Dodo, Run! Jump obstacles, duck invoices, grab coins and dash through the desert in this endless runner.',
    keywords: 'dodo dash, endless runner, running game, 3d browser game, dodo games',
    schemaGenre: ['Arcade', 'Endless Runner'],
  },
  {
    slug: 'merchant-hero-dodo',
    title: 'Merchant Hero',
    fullTitle: 'Merchant Hero',
    gameName: 'Merchant Hero',
    hook: 'Trade fair. Fly fast. Dodge fraud across the Payment Galaxy.',
    genre: 'Action',
    released: '2025-11-30',
    description:
      'Merchant Hero - Trade fair, fly fast, dodge fraud! Pilot through the Payment Galaxy, clear named enemy waves, pick payment-infra upgrades, and battle mini-bosses in this 3D space shooter by Dodo Payments.',
    social:
      'Pilot through the Payment Galaxy. Clear enemy waves, upgrade your gateway, and beat the mini-boss fraud botnets!',
    keywords: 'merchant hero, space shooter, wave shooter, 3d browser game, dodo games',
    schemaGenre: ['Arcade', 'Shooter'],
  },
  {
    slug: 'fraud-whacker-dodo',
    title: 'Fraud Whacker',
    fullTitle: 'Fraud Whacker Dodo',
    gameName: 'Fraud Whacker Dodo',
    hook: 'Block fraudulent transactions before they process. Tap fast!',
    genre: 'Arcade',
    released: '2026-02-22',
    description:
      'Fraud Whacker Dodo - Whack fraud bots and chargebacks before they clear, spare the legit transactions, and chase golden fraud combos in this 3D arcade whack-a-mole by Dodo Payments.',
    social:
      'Whack fraud bots and chargebacks before they clear, spare the legit payments, and chase golden combos!',
    keywords: 'fraud whacker, whack a mole, combo game, 3d browser game, dodo games',
    schemaGenre: ['Arcade', 'Action'],
  },
  {
    slug: 'revenue-2048-dodo',
    title: 'Revenue 2048',
    fullTitle: 'Revenue 2048 Dodo',
    gameName: 'Revenue 2048 Dodo',
    hook: 'Slide and merge revenue tiles from $1 to $1B unicorn status.',
    genre: 'Puzzle',
    released: '2026-02-22',
    description:
      'Revenue 2048 Dodo - Merge revenue tiles from $1 to $1B and watch your skyline grow. A 3D 2048-style puzzle game by Dodo Payments.',
    social: 'Merge revenue tiles from $1 to $1B and build a Unicorn business.',
    keywords: '2048, revenue game, puzzle game, merge tiles, 3d browser game, dodo games',
    schemaGenre: ['Puzzle'],
  },
  {
    slug: 'token-match-dodo',
    title: 'Token Match',
    fullTitle: 'Token Match Dodo',
    gameName: 'Token Match Dodo',
    hook: 'Flip cards to match payment tokens. Race the clock, cut your moves.',
    genre: 'Puzzle',
    released: '2026-02-22',
    description:
      'Token Match Dodo - Flip cards to pair payment tokens in this 3D memory game by Dodo Payments. Chain combos, race the clock, and use your one Peek across three ledger sizes.',
    social:
      'Match payment token pairs in this memory card game. Chain combos and beat your best across three ledger sizes.',
    keywords: 'token match, memory game, card game, 3d browser game, dodo games',
    schemaGenre: ['Puzzle', 'Arcade'],
  },
  {
    slug: 'dodo-pong',
    title: 'Dodo Pong',
    fullTitle: 'Dodo Pong',
    gameName: 'Dodo Pong',
    hook: 'Bounce payments between merchant and processor. Beat the AI to 11!',
    genre: 'Arcade',
    released: '2026-02-22',
    description:
      'Dodo Pong - Bounce payments between merchant and processor! Build rally combos, grab payment power-ups, and beat the AI processor across three difficulties in this 3D Pong by Dodo Payments.',
    social:
      'Bounce payments between merchant and processor! Build rally combos and grab power-ups to beat the AI.',
    keywords: 'dodo pong, pong game, combo pong, 3d browser game, dodo games',
    schemaGenre: ['Arcade', 'Sports'],
  },
  {
    slug: 'firewall-breaker-dodo',
    title: 'Firewall Breaker',
    fullTitle: 'Firewall Breaker Dodo',
    gameName: 'Firewall Breaker Dodo',
    hook: 'Break through layers of fraud firewalls. Power up and smash!',
    genre: 'Arcade',
    released: '2026-02-22',
    description:
      'Firewall Breaker Dodo - Smash through 9 handcrafted layers of fraud firewalls in this 3D brick breaker by Dodo Payments. Chain combos, trigger explosive bricks, grab power-ups, and earn 3 stars per level.',
    social:
      'Smash through 9 layers of fraud firewalls. Chain combos, blow up explosive bricks, and power up with PCI Shield and 2FA Ball!',
    keywords: 'firewall breaker, breakout game, brick breaker, 3d browser game, dodo games',
    schemaGenre: ['Arcade', 'Action'],
  },
  {
    slug: 'api-wordle-dodo',
    title: 'API Wordle',
    fullTitle: 'API Wordle Dodo',
    gameName: 'API Wordle Dodo',
    hook: 'Guess the 5-letter payment term in six tries. Share your streak.',
    genre: 'Word',
    released: '2026-02-22',
    description:
      'API Wordle Dodo - Guess the payment API term in 6 tries! A daily Wordle-style game in 3D by Dodo Payments.',
    social: 'Guess the payment API term in 6 tries!',
    keywords: 'wordle, word game, payment terms, daily puzzle, 3d browser game, dodo games',
    schemaGenre: ['Puzzle'],
  },
  {
    slug: 'ledger-blocks-dodo',
    title: 'Ledger Blocks',
    fullTitle: 'Ledger Blocks Dodo',
    gameName: 'Ledger Blocks Dodo',
    hook: 'Fit transaction blocks into the ledger. Clear rows to settle batches!',
    genre: 'Puzzle',
    released: '2026-02-22',
    description:
      'Ledger Blocks Dodo - Settle transaction blocks into the ledger! Hold pieces, project ghost drops and chain batch settlements in this 3D falling-block game by Dodo Payments.',
    social: 'Stack transactions in the ledger and settle batches with perfect clears!',
    keywords: 'ledger blocks, falling blocks, puzzle game, 3d browser game, dodo games',
    schemaGenre: ['Puzzle'],
  },
  {
    slug: 'currency-blitz-dodo',
    title: 'Currency Blitz',
    fullTitle: 'Currency Blitz Dodo',
    gameName: 'Currency Blitz Dodo',
    hook: 'Run the exchange desk. Convert the cash before the clock runs out.',
    genre: 'Puzzle',
    released: '2026-12-27',
    description:
      'Currency Blitz Dodo - Run an airport exchange desk and convert currencies in your head against the clock. Build streaks, freeze time and take on the daily challenge in this 3D mental maths game by Dodo Payments.',
    social:
      'Convert currencies in your head before the clock runs out. Build streaks, freeze time and beat the daily challenge.',
    keywords:
      'currency game, exchange rate quiz, mental maths game, daily challenge, 3d browser game, dodo games',
    schemaGenre: ['Puzzle', 'Educational'],
  },
  {
    slug: 'super-dodo',
    title: 'Super Dodo',
    fullTitle: 'Super Dodo',
    gameName: 'Super Dodo',
    hook: "Carry the day's payments to the bank before the cut-off. Hold jump to glide.",
    genre: 'Action',
    released: '2026-12-27',
    description:
      "Super Dodo - Put on the cape and carry the day's payments from the checkout to the bank before the cut-off. Glide between rooftops, bop fraud bots and dodge chargebacks in this 3D platformer by Dodo Payments.",
    social:
      "Carry the day's payments to the bank before the cut-off. Glide over rooftops, slip past laser gates, bop fraud bots and leave the chargebacks alone.",
    keywords: 'super dodo, platform game, 3d platformer, gliding game, 3d browser game, dodo games',
    schemaGenre: ['Platformer', 'Action'],
  },
] as const satisfies readonly GameEntry[];

export type Slug = (typeof GAMES)[number]['slug'];

export function gameBySlug(slug: Slug): GameEntry {
  const game = GAMES.find((g) => g.slug === slug);
  if (!game) throw new Error(`Unknown game: ${slug}`);
  return game;
}
