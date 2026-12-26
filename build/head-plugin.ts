import path from 'node:path';
import type { Plugin } from 'vite';
import { GAMES, type GameEntry, SITE } from '../src/manifest.ts';

const HOME = {
  title: 'Dodo Games | Free Arcade Games by Dodo Payments',
  description:
    'Dodo Games - Free 3D arcade games by Dodo Payments. Play Flappy Dodo, Payment Invaders, Transaction Snake, Checkout Rush and more in your browser.',
  keywords:
    'dodo games, free games, 3d browser games, arcade games, flappy dodo, payment games, dodo payments, online games',
  ogTitle: 'Dodo Games | Viral Arcade by Dodo Payments',
  social: 'Procrastinate responsibly. Play free arcade games while building your empire of high scores.',
  image: `${SITE}/assets/images/dodo-games.jpg`,
};

const escapeHtml = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

const jsonLd = (data: unknown) =>
  `<script type="application/ld+json">${JSON.stringify(data).replaceAll('<', '\\u003c')}</script>`;

interface PageHead {
  url: string;
  title: string;
  ogTitle: string;
  description: string;
  social: string;
  keywords: string;
  image: string;
  schema: unknown[];
}

function renderHead(page: PageHead): string {
  const meta = (name: string, content: string) => `<meta name="${name}" content="${escapeHtml(content)}">`;
  const og = (property: string, content: string) =>
    `<meta property="og:${property}" content="${escapeHtml(content)}">`;
  return [
    '<meta charset="UTF-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">',
    `<title>${escapeHtml(page.title)}</title>`,
    meta('description', page.description),
    meta('keywords', page.keywords),
    meta('author', 'Dodo Payments'),
    meta('robots', 'index, follow'),
    meta('theme-color', '#0d0d0d'),
    `<link rel="canonical" href="${page.url}">`,
    og('type', 'website'),
    og('url', page.url),
    og('title', page.ogTitle),
    og('description', page.social),
    og('image', page.image),
    og('site_name', 'Dodo Games'),
    meta('twitter:card', 'summary_large_image'),
    meta('twitter:url', page.url),
    meta('twitter:title', page.ogTitle),
    meta('twitter:description', page.social),
    meta('twitter:image', page.image),
    '<link rel="icon" type="image/x-icon" href="/assets/favicon.ico">',
    '<link rel="icon" type="image/png" sizes="16x16" href="/assets/favicon-16x16.png">',
    '<link rel="icon" type="image/png" sizes="32x32" href="/assets/favicon-32x32.png">',
    '<link rel="apple-touch-icon" sizes="180x180" href="/assets/apple-touch-icon.png">',
    '<link rel="manifest" href="/assets/site.webmanifest">',
    ...page.schema.map(jsonLd),
  ].join('\n    ');
}

const publisher = {
  '@type': 'Organization',
  name: 'Dodo Payments',
  logo: { '@type': 'ImageObject', url: `${SITE}/assets/images/dodo-logo.png` },
};

const gameUrl = (game: GameEntry) => `${SITE}/${game.slug}/`;
const gameImage = (game: GameEntry) => `${SITE}/assets/images/${game.slug}-og.jpg`;

function gameSchema(game: GameEntry) {
  return {
    '@type': 'VideoGame',
    name: game.fullTitle,
    description: game.description,
    url: gameUrl(game),
    image: gameImage(game),
    genre: game.schemaGenre,
    gamePlatform: 'Web Browser',
    applicationCategory: 'Game',
    operatingSystem: 'Any',
    playMode: 'SinglePlayer',
    publisher,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  };
}

function headForGame(game: GameEntry): PageHead {
  return {
    url: gameUrl(game),
    title: `${game.fullTitle} | Dodo Games`,
    ogTitle: `${game.fullTitle} | Dodo Games`,
    description: game.description,
    social: game.social,
    keywords: game.keywords,
    image: gameImage(game),
    schema: [{ '@context': 'https://schema.org', ...gameSchema(game) }],
  };
}

function headForHome(): PageHead {
  return {
    url: `${SITE}/`,
    ...HOME,
    schema: [
      {
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        name: 'Dodo Games',
        description: 'Free arcade games by Dodo Payments',
        url: `${SITE}/`,
        publisher,
      },
      {
        '@context': 'https://schema.org',
        '@type': 'ItemList',
        name: 'Dodo Games Arcade',
        url: `${SITE}/`,
        numberOfItems: GAMES.length,
        itemListElement: GAMES.map((game, index) => ({
          '@type': 'ListItem',
          position: index + 1,
          item: gameSchema(game),
        })),
      },
    ],
  };
}

/** Shown until the game's script takes over, so the page has real content on first paint. */
function bootCard(game: GameEntry): string {
  return `<div id="boot" class="boot"><p class="boot__title">${escapeHtml(game.title)}</p><p class="boot__hook">${escapeHtml(game.hook)}</p><p class="boot__status">Loading</p></div>
    <noscript><p class="boot__hook">${escapeHtml(game.title)} needs JavaScript. <a href="/">Back to the arcade</a></p></noscript>`;
}

/** Hub cards are plain links in the page source, so the catalogue works before and without any script. */
function hubCards(): string {
  return GAMES.map(
    (game, index) => `<li class="card" data-slug="${game.slug}" data-genre="${game.genre}">
          <a href="/${game.slug}/">
            <span class="card__art"><img src="/assets/images/${game.slug}.webp" alt="" width="960" height="504"${index < 3 ? '' : ' loading="lazy"'} decoding="async"></span>
            <span class="card__title">${escapeHtml(game.title)}</span>
            <span class="card__hook">${escapeHtml(game.hook)}</span>
            <span class="card__facts"><span>${game.genre}</span></span>
          </a>
        </li>`,
  ).join('\n        ');
}

function sitemap(lastmod: string): string {
  const url = (loc: string, freq: string, priority: string) =>
    `  <url>\n    <loc>${loc}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>${freq}</changefreq>\n    <priority>${priority}</priority>\n  </url>`;
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    url(`${SITE}/`, 'weekly', '1.0'),
    ...GAMES.map((game) => url(gameUrl(game), 'monthly', '0.8')),
    '</urlset>',
    '',
  ].join('\n');
}

/** Fills `<!--head-->`, `<!--boot-->` and `<!--cards-->` from the manifest, and writes sitemap.xml. */
export function headPlugin(root: string): Plugin {
  return {
    name: 'dodo-head',
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        const dir = path.relative(root, path.dirname(ctx.filename));
        const game = GAMES.find((g) => g.slug === dir);
        if (!game && dir !== '') throw new Error(`${dir}/index.html has no entry in src/manifest.ts`);
        if (!game && !html.includes('<!--head-->')) return html;
        return html
          .replace('<!--head-->', () => renderHead(game ? headForGame(game) : headForHome()))
          .replace('<!--boot-->', () => (game ? bootCard(game) : ''))
          .replace('<!--cards-->', hubCards);
      },
    },
    generateBundle() {
      const lastmod = new Date().toISOString().slice(0, 10);
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemap(lastmod) });
    },
  };
}
