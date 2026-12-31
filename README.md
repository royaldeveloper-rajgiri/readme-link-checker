# README Link Checker

**Live demo:** https://royaldeveloper-rajgiri.github.io/readme-link-checker/

Paste a GitHub repository URL and check every link in its README — which ones work,
which redirect, which are broken, and which are slow. Built as a small 7-day
collaboration project: one person builds, a partner guides the UI and spots mistakes.

## Features

- Fetches the README from the repository's default branch through the GitHub API, with a raw-file fallback
- Extracts Markdown links, images, reference-style links, HTML `href`/`src`, autolinks and bare URLs, while ignoring code examples
- Resolves relative links (e.g. `docs/guide.md`) against the repository
- Checks links gently: limited concurrency + timeout, servers are not hammered
- Clear loading, progress, and error states (empty input, private/missing repo, no README)
- Results grouped **Working / Redirected / Could not verify / Broken** with HTTP status and a clear verdict
- Slow links (over 3 seconds) are flagged
- Copy report copies a grouped Markdown report to share
- No backend, no sign-up, no tracking by the app - plain HTML, CSS, and JavaScript
- README downloads and link checks make direct requests from your browser without cookies or a Referer header. Destination servers can still see your IP address and request URL; browser CORS restrictions still apply.

## Run locally

Open `index.html` in a browser, or serve the folder:

```bash
npx serve .
```

## Tests

```bash
node tests/logic.test.js
node tests/app.test.js
```

## Limitations

- Some websites block browser-based checks (CORS), require sign-in, or rate-limit requests; those links are
  shown as “Could not verify” rather than broken. Open those links manually to confirm them.
- The unauthenticated GitHub API is rate-limited. If that limit is reached, the checker falls back to raw README files on `main` or `master`.

## Credit

Built by [Raj Giri](https://github.com/royaldeveloper-rajgiri) — Royal Web Service, Gorakhpur.
UI guidance and review: collaboration partner (to be credited here).

## License

MIT — see [LICENSE](LICENSE).
