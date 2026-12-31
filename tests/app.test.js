'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const L = require('../js/logic.js');
const app = fs.readFileSync(path.join(__dirname, '../js/app.js'), 'utf8');

async function runCheck(fallback) {
  const elements = new Map();
  const requests = [];
  const mockElement = () => ({
    style: {}, hidden: true, disabled: false, value: '',
    addEventListener() {}, querySelector() { return null; }
  });
  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, mockElement());
      return elements.get(id);
    }
  };
  const readme = '[Site](https://example.com/guide) [Blocked](https://blocked.example/)';
  const apiUrl = L.readmeApiUrl('owner', 'repo');
  const rawUrl = L.rawReadmeUrls('owner', 'repo')[0];
  const fetch = async (url, options) => {
    requests.push({ url, options });
    if (url === apiUrl) {
      if (fallback) return { status: 429, ok: false };
      return { status: 200, ok: true, json: async () => ({
        content: Buffer.from(readme).toString('base64'),
        download_url: 'https://raw.githubusercontent.com/owner/repo/main/README.md',
        path: 'README.md'
      }) };
    }
    if (url === rawUrl) return { ok: true, text: async () => readme };
    if (url === 'https://blocked.example/') throw new TypeError('Failed to fetch');
    return { status: 200, redirected: false, url };
  };
  vm.runInNewContext(app, {
    window: { LinkCheckerLogic: L }, document, fetch,
    location: { search: '?repo=owner/repo' },
    URLSearchParams, AbortController, setTimeout, clearTimeout,
    MutationObserver: class { observe() {} }
  });
  for (let i = 0; i < 100 && document.getElementById('checkBtn').disabled; i++) {
    await new Promise(resolve => setImmediate(resolve));
  }
  assert.equal(document.getElementById('checkBtn').disabled, false);
  assert.match(document.getElementById('status').textContent, /Done. Checked 2/);
  assert.match(document.getElementById('results').innerHTML, /Could not verify/);
  assert.equal(requests.length, fallback ? 4 : 3);
  assert.equal(requests[0].options.headers.Accept, 'application/vnd.github+json');
  assert.equal(requests.at(-1).options.redirect, 'follow');
  for (const { url, options } of requests) {
    assert.equal(options?.credentials, 'omit', url);
    assert.equal(options?.referrerPolicy, 'no-referrer', url);
  }
}

(async () => {
  await runCheck(false);
  console.log('ok - API README and link checks omit credentials and referrer');
  await runCheck(true);
  console.log('ok - raw README fallback also omits credentials and referrer');
})().catch(err => { console.error(err); process.exitCode = 1; });
