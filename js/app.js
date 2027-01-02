'use strict';
(function () {
  var L = window.LinkCheckerLogic || window.Logic;
  var input = document.getElementById('repoInput');
  var btn = document.getElementById('checkBtn');
  var statusEl = document.getElementById('status');
  var progress = document.getElementById('progress');
  var bar = document.getElementById('progressBar');
  var summaryEl = document.getElementById('summary');
  var resultsEl = document.getElementById('results');
  var TIMEOUT = 8000, CONCURRENCY = 4;
  var LABELS = { broken: 'Broken', unverifiable: 'Could not verify', redirect: 'Redirected', ok: 'Working' };
  var ORDER = ['broken', 'unverifiable', 'redirect', 'ok'];

  function setStatus(msg, isError) {
    statusEl.textContent = msg || '';
    statusEl.className = 'status' + (isError ? ' error' : '');
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function fetchWithTimeout(url, options) {
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, TIMEOUT);
    var start = Date.now();
    var opts = options || {};
    opts.method = 'GET';
    opts.signal = ctrl.signal;
    opts.redirect = 'follow';
    return fetch(url, opts).then(function (res) {
      clearTimeout(timer);
      if (res.body && res.body.cancel) res.body.cancel().catch(function () {});
      return { status: res.status, redirected: res.redirected, finalUrl: res.url, ms: Date.now() - start };
    }).catch(function () {
      clearTimeout(timer);
      return { status: 0, redirected: false, finalUrl: '', ms: Date.now() - start };
    });
  }

  function branchFromDownloadUrl(url, owner, repo, path) {
    var prefix = 'https://raw.githubusercontent.com/' + owner + '/' + repo + '/';
    if (!url || url.indexOf(prefix) !== 0) return 'main';
    var rest = url.slice(prefix.length);
    var suffix = '/' + path;
    if (path && rest.slice(-suffix.length) === suffix) return rest.slice(0, -suffix.length) || 'main';
    return rest.split('/')[0] || 'main';
  }

  function fetchReadmeFromRaw(owner, repo) {
    var urls = L.rawReadmeUrls(owner, repo);
    var index = 0;
    function attempt() {
      if (index >= urls.length) return Promise.resolve(null);
      var url = urls[index++];
      return fetch(url).then(function (res) {
        if (!res.ok) return attempt();
        return res.text().then(function (text) {
          var parts = url.split('/');
          return { text: text, branch: parts[5], path: parts.slice(6).join('/') };
        });
      }).catch(attempt);
    }
    return attempt();
  }

  function fetchReadme(owner, repo) {
    return fetch(L.readmeApiUrl(owner, repo), {
      headers: { Accept: 'application/vnd.github+json' }
    }).then(function (res) {
      if (res.status === 404) return null;
      if (!res.ok) return fetchReadmeFromRaw(owner, repo);
      return res.json().then(function (data) {
        if (!data || !data.content) return fetchReadmeFromRaw(owner, repo);
        return {
          text: L.decodeBase64Utf8(data.content),
          branch: branchFromDownloadUrl(data.download_url, owner, repo, data.path),
          path: data.path || 'README.md'
        };
      });
    }).catch(function () { return fetchReadmeFromRaw(owner, repo); });
  }

  function checkOne(link, owner, repo, branch, readmePath) {
    var url = L.resolveLink(link.url, owner, repo, branch, readmePath);
    if (!url) return Promise.resolve(null);
    var apiUrl = L.githubApiUrlFor(url);
    var options = apiUrl ? { headers: { Accept: 'application/vnd.github+json' } } : {};
    return fetchWithTimeout(apiUrl || url, options).then(function (r) {
      var category = L.classifyStatus(r.status, r.redirected && !apiUrl, r.ms).group;
      
      var note = '';
      if (r.status === 0) {
        note = 'CORS, a network error or a timeout prevented verification from the browser. This does not prove the link is broken.';
      } else if (category === 'unverifiable') {
        note = 'The site blocked or rate-limited this browser check. Open the link manually to verify it.';
      } else if (category === 'redirect' && r.finalUrl && r.finalUrl !== url) {
        note = 'Redirects to ' + r.finalUrl;
      }
      return {
        url: link.url, resolved: url, text: link.text, status: r.status || 'ERR', ms: r.ms,
        category: category, group: category, slow: r.ms > 3000, note: note
      };
    });
  }

  function checkAll(links, owner, repo, branch, readmePath, onProgress) {
    var results = [];
    var queue = links.map(function (link, index) { return { link: link, index: index }; });
    var done = 0;
    function worker() {
      if (!queue.length) return Promise.resolve();
      var item = queue.shift(); var link = item.link;
      return checkOne(link, owner, repo, branch, readmePath).then(function (r) {
        if (r) results[item.index] = r;
        done++;
        if (onProgress) onProgress(done, links.length);
        return worker();
      });
    }
    var workers = [];
    for (var i = 0; i < Math.min(CONCURRENCY, links.length); i++) workers.push(worker());
    return Promise.all(workers).then(function () { return results.filter(Boolean); });
  }

  function stat(label, value, cls) {
    return '<div class="stat ' + cls + '"><b>' + value + '</b><span>' + label + '</span></div>';
  }

  function render(results) {
    var s = L.summarize(results);
    var verdictClass = s.broken > 0 ? 'fail' : (s.unverifiable > 0 ? 'warn' : 'pass');
    summaryEl.hidden = false;
    summaryEl.innerHTML =
      '<div class="verdict ' + verdictClass + '">' + esc(s.verdict + (s.broken ? ' - ' + s.broken + ' broken link(s)' : s.unverifiable ? ' - ' + s.unverifiable + ' link(s) need manual checking' : ' - no broken links')) + '</div>' +
      stat('Total links', s.total, '') +
      stat('Working', s.ok, 'ok') +
      stat('Redirects', s.redirect, 'redirect') +
      stat('Could not verify', s.unverifiable, 'unverifiable') +
      stat('Broken', s.broken, 'broken');
    var html = '';
    ORDER.forEach(function (group) {
      var items = results.filter(function (r) { return r.category === group; });
      if (!items.length) return;
      html += '<section class="group ' + group + '"><h3>' + LABELS[group] + ' (' + items.length + ')</h3><ul>';
      items.forEach(function (r) {
        html += '<li><span class="code">' + esc(r.status) + '</span>' +
          '<span><a href="' + esc(r.resolved || r.url) + '" target="_blank" rel="noopener noreferrer">' + esc(r.url) + '</a>' +
          (r.note ? '<br><span class="note">' + esc(r.note) + '</span>' : '') + '</span>' +
          (r.slow ? '<span class="slow">slow ' + (r.ms / 1000).toFixed(1) + 's</span>' : '') +
          '</li>';
      });
      html += '</ul></section>';
    });
    resultsEl.innerHTML = html;
  }

  function run() {
    var parsed = L.parseRepoUrl(input.value);
    summaryEl.hidden = true;
    resultsEl.innerHTML = '';
    if (!input.value.trim()) { setStatus('Please paste a GitHub repository URL first.', true); return; }
    if (!parsed) {
      setStatus('That does not look like a GitHub repository URL. Example: https://github.com/owner/repository', true);
      return;
    }
    btn.disabled = true;
    // Clear any previous checked-repo label; it is set again only when this
    // check completes, so Copy report can never name a stale repository.
    summaryEl.dataset.repoLabel = '';
    progress.hidden = false;
    bar.style.width = '5%';
    setStatus('Fetching README from ' + parsed.owner + '/' + parsed.repo + ' \u2026');
    fetchReadme(parsed.owner, parsed.repo).then(function (readme) {
      if (!readme) {
        throw new Error('No README was found. The repository may be private, may not exist, or may not have a README on its default branch.');
      }
      var links = L.extractLinks(readme.text);
      if (!links.length) {
        setStatus('README found, but it contains no links to check.');
        return null;
      }
      setStatus('Checking ' + links.length + ' link(s) \u2026');
      return checkAll(links, parsed.owner, parsed.repo, readme.branch, readme.path, function (done, total) {
        bar.style.width = Math.round(done / total * 100) + '%';
        setStatus('Checking links \u2026 ' + done + ' / ' + total);
      }).then(function (results) {
        // Record the repository these results belong to. Copy report reads
        // this, not the input box, which may be edited after the check.
        summaryEl.dataset.repoLabel = parsed.owner + '/' + parsed.repo;
        render(results);
        setStatus('Done. Checked ' + results.length + ' link(s) in ' + parsed.owner + '/' + parsed.repo + '.');
      });
    }).catch(function (err) {
      setStatus(err.message || 'Something went wrong. Please check the URL and your connection, then try again.', true);
    }).then(function () {
      progress.hidden = true;
      btn.disabled = false;
    });
  }

  btn.addEventListener('click', run);
  input.addEventListener('keydown', function (e) { if (e.key === 'Enter') run(); });
  var shared = new URLSearchParams(location.search).get('repo');
  if (shared && L.parseRepoUrl(shared)) {
    input.value = shared;
    run();
  }
})();
// Copy report: Raj's UI wiring for Abu's buildReport in logic.js.
// Reads the rendered result rows, so the report always matches what is on screen.
(function () {
  var L = window.LinkCheckerLogic || window.Logic;
  var copyBtn = document.getElementById('copyBtn');
  var copyStatus = document.getElementById('copyStatus');
  var checkBtn = document.getElementById('checkBtn');
  var input = document.getElementById('repoInput');
  var resultsEl = document.getElementById('results');
  var summaryEl = document.getElementById('summary');
  if (!copyBtn || !copyStatus || !L || !L.buildReport) return;

  function collectResults() {
    var out = [];
    resultsEl.querySelectorAll('.group').forEach(function (section) {
      var group = section.className.replace('group', '').trim();
      section.querySelectorAll('li').forEach(function (row) {
        var code = row.querySelector('.code');
        var link = row.querySelector('a');
        var note = row.querySelector('.note');
        var slow = row.querySelector('.slow');
        var seconds = slow ? parseFloat(slow.textContent.replace(/[^0-9.]/g, '')) : null;
        out.push({
          group: group,
          category: group,
          status: code ? code.textContent.trim() : '',
          url: link ? link.textContent.trim() : '',
          resolved: link ? link.href : '',
          note: note ? note.textContent.trim() : '',
          slow: !!slow,
          ms: seconds ? Math.round(seconds * 1000) : null
        });
      });
    });
    return out;
  }

  function syncCopyBtn() {
    var hasResults = !summaryEl.hidden && !!resultsEl.querySelector('.group li');
    copyBtn.disabled = !hasResults;
    if (!hasResults) copyStatus.textContent = '';
  }

  new MutationObserver(syncCopyBtn).observe(resultsEl, { childList: true });
  new MutationObserver(syncCopyBtn).observe(summaryEl, { attributes: true, attributeFilter: ['hidden'] });
  checkBtn.addEventListener('click', function () {
    copyBtn.disabled = true;
    copyStatus.textContent = '';
  });

  copyBtn.addEventListener('click', function () {
    var results = collectResults();
    if (!results.length) return;
    // Name the repository that was actually checked (recorded on the
    // summary when the check completed), even if the input box has since
    // been edited to a different repository.
    var checkedLabel = summaryEl.dataset ? summaryEl.dataset.repoLabel : '';
    var label = L.reportRepoLabel
      ? L.reportRepoLabel(checkedLabel, input.value)
      : (checkedLabel || input.value.trim());
    navigator.clipboard.writeText(L.buildReport(results, label)).then(function () {
      copyStatus.textContent = 'Report copied.';
    }).catch(function () {
      copyStatus.textContent = 'Could not copy — your browser blocked clipboard access.';
    });
  });

  syncCopyBtn();
})();
// Collapse the Working links by default so long reports stay focused on
// the links that need attention. The count stays visible in the heading.
(function () {
  var resultsEl = document.getElementById('results');
  if (!resultsEl) return;

  function collapseWorking() {
    var section = resultsEl.querySelector('.group.ok');
    if (!section || section.querySelector('.toggle-working')) return;
    var heading = section.querySelector('h3');
    var list = section.querySelector('ul');
    if (!heading || !list || !list.children.length) return;

    list.id = 'working-list';
    list.hidden = true;

    var toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'toggle-working';
    toggle.textContent = 'Show';
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-controls', 'working-list');
    toggle.setAttribute('aria-label', 'Show working links');
    toggle.addEventListener('click', function () {
      var expanded = toggle.getAttribute('aria-expanded') === 'true';
      toggle.setAttribute('aria-expanded', String(!expanded));
      toggle.setAttribute('aria-label', expanded ? 'Show working links' : 'Hide working links');
      toggle.textContent = expanded ? 'Show' : 'Hide';
      list.hidden = expanded;
    });
    heading.appendChild(document.createTextNode(' '));
    heading.appendChild(toggle);
  }

  new MutationObserver(collapseWorking).observe(resultsEl, { childList: true });
  collapseWorking();
})();
