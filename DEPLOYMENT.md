# Deployment

The site is static files on Cloudflare Pages, in the project `dodo-games`.

## Automatic

Every push to `main` runs `.github/workflows/deploy.yml`, which builds the site and publishes `dist/` to production. Merging a pull request is a release. It needs two repository secrets: `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.

Pull requests get checked by `.github/workflows/ci.yml` but not deployed. To try one before merging:

```bash
npm ci
npm run build
npm run preview    # http://localhost:4173
```

## By hand

```bash
npx wrangler login
npm run deploy
```

## Undoing a release

In the Cloudflare dashboard, open **Workers & Pages**, then **dodo-games**, then **Deployments**. Pick the last good deployment and choose **Rollback**. Then revert the commit on `main`, or the next push will bring the problem back.

## Good to know

- Files under `/build/` have a hash in their name and are cached for a year (`public/_headers`). Files under `/assets/` keep their names because other sites link to them, so they are not.
- Unknown addresses show `404.html` with status 404.
- The build needs Node 22.18 or newer. The workflow uses Node 24.
- `games.dodopayments.com` is a proxied CNAME to the Pages project, set under **Custom domains**.
