'use strict';
const assert = require('assert');
const L = require('../js/logic.js');
let passed = 0;
function t(name, fn) { fn(); passed++; console.log('ok -', name); }

t('parseRepoUrl full url', () => {
  assert.deepStrictEqual(L.parseRepoUrl('https://github.com/royaldeveloper-rajgiri/dukaan-khata'),
    { owner: 'royaldeveloper-rajgiri', repo: 'dukaan-khata' });
});
t('parseRepoUrl shorthand, .git, trailing slash and ssh', () => {
  assert.deepStrictEqual(L.parseRepoUrl('owner/repo.git'), { owner: 'owner', repo: 'repo' });
  assert.deepStrictEqual(L.parseRepoUrl('owner/repo/'), { owner: 'owner', repo: 'repo' });
  assert.deepStrictEqual(L.parseRepoUrl('git@github.com:owner/repo.git'), { owner: 'owner', repo: 'repo' });
  assert.deepStrictEqual(L.parseRepoUrl('github.com/owner/repo'), { owner: 'owner', repo: 'repo' });
});
t('parseRepoUrl rejects junk and reserved GitHub paths', () => {
  assert.strictEqual(L.parseRepoUrl(''), null);
  assert.strictEqual(L.parseRepoUrl('https://example.com/a/b'), null);
  assert.strictEqual(L.parseRepoUrl('https://github.com/onlyowner'), null);
  assert.strictEqual(L.parseRepoUrl('https://github.com/orgs/community/discussions/216653'), null);
  assert.strictEqual(L.parseRepoUrl('https://github.com/settings/profile'), null);
});
t('extract markdown, image, html, autolink; skip anchors/mailto; dedupe', () => {
  const md = '[Site](https://a.com) ![logo](img/logo.png) <a href="https://b.com">b</a> ' +
    '<https://c.com> [x](#section) [m](mailto:a@b.com) [again](https://a.com)';
  const urls = L.extractLinks(md).map(x => x.url);
  assert.deepStrictEqual(urls, ['https://a.com', 'img/logo.png', 'https://b.com', 'https://c.com']);
});
t('extract bare urls and reference-style links', () => {
  const md = 'Live demo: https://example.github.io/tool/. See [the guide][guide].\n\n[guide]: docs/guide.md "Guide"';
  const urls = L.extractLinks(md).map(x => x.url);
  assert.deepStrictEqual(urls, ['https://example.github.io/tool/', 'docs/guide.md']);
});
t('ignore links inside code examples', () => {
  const md = '[real](https://real.example)\n\n```md\n[example](https://example.invalid)\n```\n\nUse `[also example](https://also.invalid)` in markdown.';
  assert.deepStrictEqual(L.extractLinks(md).map(x => x.url), ['https://real.example']);
});
t('resolve relative link against raw base', () => {
  assert.strictEqual(L.resolveLink('docs/guide.md', 'o', 'r', 'main'),
    'https://raw.githubusercontent.com/o/r/main/docs/guide.md');
  assert.strictEqual(L.resolveLink('./LICENSE', 'o', 'r'),
    'https://raw.githubusercontent.com/o/r/main/LICENSE');
  assert.strictEqual(L.resolveLink('https://x.com/y', 'o', 'r'), 'https://x.com/y');
});
t('resolve parent, root-relative and readme-directory links', () => {
  assert.strictEqual(L.resolveLink('../LICENSE', 'o', 'r', 'main', 'docs/README.md'),
    'https://raw.githubusercontent.com/o/r/main/LICENSE');
  assert.strictEqual(L.resolveLink('guide.md', 'o', 'r', 'develop', '.github/README.md'),
    'https://raw.githubusercontent.com/o/r/develop/.github/guide.md');
  assert.strictEqual(L.resolveLink('/other/project', 'o', 'r'), 'https://github.com/other/project');
  assert.strictEqual(L.resolveLink('//cdn.example.com/a.js', 'o', 'r'), 'https://cdn.example.com/a.js');
});
t('classify ok / redirect / broken / slow', () => {
  assert.strictEqual(L.classify(200, false, 100).group, 'ok');
  assert.strictEqual(L.classify(200, true, 100).group, 'redirect');
  assert.strictEqual(L.classify(301, false, 100).group, 'redirect');
  assert.strictEqual(L.classify(404, false, 100).group, 'broken');
  assert.strictEqual(L.classify(500, false, 100).group, 'broken');
  assert.strictEqual(L.classify(200, false, 4000).slow, true);
  assert.strictEqual(L.classify(200, false, 100).slow, false);
});
t('classify blocked, rate-limited and unreachable checks as unverifiable', () => {
  assert.strictEqual(L.classify(0, false, 100).group, 'unverifiable');
  assert.strictEqual(L.classify(401, false, 100).group, 'unverifiable');
  assert.strictEqual(L.classify(403, false, 100).group, 'unverifiable');
  assert.strictEqual(L.classify(429, false, 100).group, 'unverifiable');
});
t('summarize counts, verdict and pass', () => {
  const s = L.summarize([
    { group: 'ok' }, { group: 'ok', slow: true }, { group: 'redirect' },
    { group: 'unverifiable' }, { group: 'broken' }
  ]);
  assert.deepStrictEqual(s, {
    total: 5, ok: 2, redirect: 1, broken: 1, unverifiable: 1, slow: 1,
    pass: false, verdict: 'FAIL'
  });
  assert.strictEqual(L.summarize([{ group: 'ok' }]).verdict, 'PASS');
  assert.strictEqual(L.summarize([{ group: 'unverifiable' }]).verdict, 'PASS WITH WARNINGS');
  assert.strictEqual(L.summarize([]).verdict, 'NO LINKS');
  assert.strictEqual(L.summarize([]).pass, false);
});
t('github api mapping for profile, repository, file and issue links', () => {
  assert.strictEqual(L.githubApiUrlFor('https://github.com/royaldeveloper-rajgiri'),
    'https://api.github.com/users/royaldeveloper-rajgiri');
  assert.strictEqual(L.githubApiUrlFor('https://github.com/o/r'),
    'https://api.github.com/repos/o/r');
  assert.strictEqual(L.githubApiUrlFor('https://github.com/o/r/blob/main/docs/guide.md'),
    'https://api.github.com/repos/o/r/contents/docs/guide.md?ref=main');
  assert.strictEqual(L.githubApiUrlFor('https://github.com/o/r/pull/12'),
    'https://api.github.com/repos/o/r/issues/12');
  assert.strictEqual(L.githubApiUrlFor('https://github.com/o/r/releases/latest'), 'https://api.github.com/repos/o/r/releases/latest'); assert.strictEqual(L.githubApiUrlFor('https://github.com/o/r/actions/workflows/test.yml/badge.svg'), 'https://api.github.com/repos/o/r/actions/workflows/test.yml'); assert.strictEqual(L.githubApiUrlFor('https://example.com/o/r'), null);
});
t('readme api url and base64 decoding', () => {
  assert.strictEqual(L.readmeApiUrl('o', 'r'), 'https://api.github.com/repos/o/r/readme'); assert.ok(L.rawReadmeUrls('o', 'r').includes('https://raw.githubusercontent.com/o/r/master/README')); assert.ok(L.rawReadmeUrls('o', 'r').includes('https://raw.githubusercontent.com/o/r/main/.github/README.md'));
  assert.strictEqual(L.decodeBase64Utf8(Buffer.from('caf\u00e9 \u2713', 'utf8').toString('base64')), 'caf\u00e9 \u2713');
});
console.log('\n' + passed + ' tests passed');
t('buildReport creates a grouped Markdown report', () => {
  const report = L.buildReport([
    { group: 'ok', status: 200, url: 'https://example.com' },
    { group: 'broken', status: 404, url: 'docs/missing.md', resolved: 'https://raw.githubusercontent.com/o/r/main/docs/missing.md' }
  ], 'o/r');
  assert.ok(report.includes('# README link check: o/r'));
  assert.ok(report.includes('Verdict: FAIL'));
  assert.ok(report.includes('## Broken (1)'));
  assert.ok(report.indexOf('## Broken') < report.indexOf('## Working'));
});
console.log(passed + ' tests passed including report builder');
