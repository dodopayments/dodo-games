import type { BrowserContext, Page } from '@playwright/test';

interface Watch {
  errors: string[];
  foreign: string[];
}

const isAnalytics = (url: string) =>
  URL.canParse(url) && new URL(url).hostname === 'www.googletagmanager.com';

/** Blocks Google Analytics, and records page errors and any other third-party request. */
export async function watch(context: BrowserContext, page: Page): Promise<Watch> {
  const seen: Watch = { errors: [], foreign: [] };
  await context.route(
    (url) => isAnalytics(url.href),
    (route) => route.abort(),
  );
  page.on('pageerror', (error) => seen.errors.push(error.stack ?? error.message));
  page.on('console', (message) => {
    // Chromium logs the blocked analytics script as a console error with this address.
    if (message.type() === 'error' && !isAnalytics(message.location().url)) {
      seen.errors.push(message.text());
    }
  });
  page.on('request', (request) => {
    const { hostname, protocol } = new URL(request.url());
    if (!protocol.startsWith('http') || hostname === '127.0.0.1') return;
    if (!isAnalytics(request.url())) seen.foreign.push(request.url());
  });
  return seen;
}
