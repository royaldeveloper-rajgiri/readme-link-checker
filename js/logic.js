'use strict';

var RESERVED_OWNERS = {
  about: true, account: true, collections: true, codespaces: true,
  dashboard: true, explore: true, features: true, gist: true,
  issues: true, join: true, login: true, marketplace: true, new: true,
  notifications: true, organizations: true, orgs: true, pricing: true,
  pulls: true, search: true, settings: true, signup: true,
  sponsors: true, topics: true, trending: true
};

function validOwner(owner) {
  return /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(owner) &&
    owner.indexOf('--') === -1 && !RESERVED_OWNERS[owner.toLowerCase()];
}

function validRepo(repo) {
  return /^[A-Za-z0-9._-]{1,100}$/.test(repo) && repo !== '.' && repo !== '..';
}

function repoResult(owner, repo) {
  repo = String(repo || '').replace(/\.git$/i, '');
  if (!validOwner(owner) || !validRepo(repo)) return null;
  return { owner: owner, repo: repo };
}

function parseRepoUrl(input) {
  if (!input || typeof input !== 'string') return null;
  var s = input.trim();
  if (!s) return null;
  var ssh = s.match(/^(?:git@github\.com:|ssh:\/\/git@github\.com\/)([^/]+)\/([^/]+?)\/?$/i);
  if (ssh) return repoResult(ssh[1], ssh[2]);
  var short = s.match(/^([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+?)\/?$/);
  if (short) return repoResult(short[1], short[2]);
  try {
    var u = new URL(s.indexOf('://') === -1 ? 'https://' + s : s);
    if (!/^(www\.)?github\.com$/i.test(u.hostname)) return null;
    var parts = u.pathname.split('/').filter(Boolean).map(function (part) {
      try { return decodeURIComponent(part); } catch (e) { return part; }
    });
    if (parts.length < 2) return null;
    return repoResult(parts[0], parts[1]);
  } catch (e) {
    return null;
  }
}

function readmeApiUrl(owner, repo) {
  return 'https://api.github.com/repos/' + encodeURIComponent(owner) + '/' +
    encodeURIComponent(repo) + '/readme';
}

function rawReadmeUrls(owner, repo) {
  var base = 'https://raw.githubusercontent.com/' + owner + '/' + repo + '/';
  return [base + 'main/README.md', base + 'master/README.md',
          base + 'main/readme.md', base + 'master/readme.md', base + 'main/README', base + 'master/README', base + 'main/README.markdown', base + 'master/README.markdown', base + 'main/.github/README.md', base + 'master/.github/README.md', base + 'main/docs/README.md', base + 'master/docs/README.md'];
}

function decodeBase64Utf8(value) {
  var clean = String(value || '').replace(/\s/g, '');
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(clean, 'base64').toString('utf8');
  }
  var binary = atob(clean);
  var bytes = new Uint8Array(binary.length);
  for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder('utf-8').decode(bytes);
}

function extractLinks(markdown) {
  if (!markdown) return [];
  var source = String(markdown)
    .replace(/^```[^\n]*\n[\s\S]*?^```[^\n]*$/gm, '')
    .replace(/^~~~[^\n]*\n[\s\S]*?^~~~[^\n]*$/gm, '')
    .replace(/`[^`\n]+`/g, '');
  var candidates = [];
  var spans = [];
  function add(url, text, index, length) {
    if (!url) return;
    url = url.trim().replace(/^<|>$/g, '');
    if (!url || url.charAt(0) === '#') return;
    if (/^(mailto:|tel:|javascript:|data:)/i.test(url)) return;
    candidates.push({ url: url, text: (text || '').trim(), index: index });
    spans.push([index, index + length]);
  }
  var m;
  var reference = /^\s{0,3}\[([^\]]+)\]:\s*<?([^\s>]+)>?(?:\s+["'(].*)?$/gm;
  while ((m = reference.exec(source)) !== null) {
    if (m[1].charAt(0) !== '^') add(m[2], m[1], m.index, m[0].length);
  }
  var md = /!?\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+["'][^"']*["'])?\s*\)/g;
  while ((m = md.exec(source)) !== null) add(m[2], m[1], m.index, m[0].length);
  var html = /<(?:a|img|link|source)\b[^>]*?\b(?:href|src)\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/gi;
  while ((m = html.exec(source)) !== null) {
    add(m[1] || m[2] || m[3], '', m.index, m[0].length);
  }
  var autolink = /<((?:https?:\/\/|www\.)[^\s>]+)>/g;
  while ((m = autolink.exec(source)) !== null) {
    add(m[1], m[1], m.index, m[0].length);
  }
  var bare = /\bhttps?:\/\/[^\s<>"'`]+/g;
  while ((m = bare.exec(source)) !== null) {
    var inside = spans.some(function (span) {
      return m.index >= span[0] && m.index < span[1];
    });
    if (inside) continue;
    var url = m[0].replace(/[.,;:!?]+$/, '');
    while (/[)\]}]$/.test(url) &&
        url.split('(').length <= url.split(')').length) {
      url = url.slice(0, -1).replace(/[.,;:!?]+$/, '');
    }
    add(url, url, m.index, m[0].length);
  }
  candidates.sort(function (a, b) { return a.index - b.index; });
  var seen = {};
  var found = [];
  candidates.forEach(function (candidate) {
    if (seen[candidate.url]) return;
    seen[candidate.url] = true;
    found.push({ url: candidate.url, text: candidate.text });
  });
  return found;
}

var EXTENSIONLESS_FILES = {
  license: true, licence: true, copying: true, notice: true, readme: true,
  changelog: true, contributing: true, 'code_of_conduct': true,
  makefile: true, dockerfile: true, authors: true, install: true,
  news: true, todo: true, gemfile: true, rakefile: true, procfile: true,
  '.gitignore': true, '.gitattributes': true, '.editorconfig': true,
  '.npmignore': true, '.dockerignore': true, '.env.example': true
};

function encodePath(path) {
  return path.split('/').map(function (part) {
    try { part = decodeURIComponent(part); } catch (e) { /* keep as-is */ }
    return encodeURIComponent(part);
  }).join('/');
}

// A repo path is a folder when it ends in '/', or when its last segment has
// no file extension and is not a well-known extensionless file (LICENSE...).
// Folder links must not go to raw.githubusercontent.com, which serves only
// files and 404s on directories; a tree URL is mapped to the contents API
// by githubApiUrlFor, which succeeds for both folders and files.
function isFolderPath(path, trailingSlash) {
  if (trailingSlash) return true;
  var base = path.split('/').pop() || '';
  if (!base) return true;
  if (base === '.github') return true;
  var lower = base.toLowerCase();
  if (EXTENSIONLESS_FILES[lower]) return false;
  if (/^(license|licence|copying|notice)[-_.]/.test(lower)) return false;
  if (base.charAt(0) === '.' && base.indexOf('.', 1) === -1) return false;
  return !/\.[A-Za-z0-9]{1,10}$/.test(base);
}

function resolveLink(href, owner, repo, branch, readmePath) {
  if (!href) return null;
  href = href.trim();
  if (!href || href.charAt(0) === '#') return null;
  if (/^(mailto:|tel:|javascript:|data:)/i.test(href)) return null;
  if (/^https?:\/\//i.test(href)) return href;
  if (href.indexOf('//') === 0) return 'https:' + href;
  branch = branch || 'main';
  var suffixAt = href.search(/[?#]/);
  var pathPart = suffixAt === -1 ? href : href.slice(0, suffixAt);
  var suffix = suffixAt === -1 ? '' : href.slice(suffixAt);
  var trailingSlash = pathPart.length > 1 && pathPart.charAt(pathPart.length - 1) === '/';
  var repoPage = 'https://github.com/' + encodeURIComponent(owner) + '/' +
    encodeURIComponent(repo);

  // Root-relative links in a README are relative to the repository root,
  // e.g. /docs/file.md is that file in this repo, not github.com/docs/...
  // Blob/tree URLs are checked through the contents API (githubApiUrlFor).
  if (pathPart.charAt(0) === '/') {
    var rootPath = pathPart.replace(/^\/+/, '').replace(/\/+$/, '');
    if (!rootPath) return repoPage + suffix;
    var rootKind = isFolderPath(rootPath, trailingSlash) ? 'tree' : 'blob';
    return repoPage + '/' + rootKind + '/' + encodeURIComponent(branch) +
      '/' + encodePath(rootPath) + suffix;
  }

  // Normalise the link against the README's directory inside the repo.
  var directory = '';
  if (readmePath && readmePath.indexOf('/') !== -1) {
    directory = readmePath.slice(0, readmePath.lastIndexOf('/') + 1);
  }
  var segments = directory ? directory.replace(/\/$/, '').split('/') : [];
  var escapesRoot = false;
  pathPart.split('/').forEach(function (segment) {
    if (!segment || segment === '.') return;
    if (segment === '..') {
      if (segments.length) segments.pop();
      else escapesRoot = true;
    } else {
      segments.push(segment);
    }
  });

  if (escapesRoot) {
    // e.g. ../../issues from a root README is the repository's Issues page.
    // Resolve exactly as GitHub renders it: against the README's blob URL.
    var blobBase = repoPage + '/blob/' + encodeURIComponent(branch) + '/' +
      encodePath(readmePath || 'README.md');
    try {
      return new URL(pathPart.replace(/ /g, '%20'), blobBase).href + suffix;
    } catch (e) {
      return repoPage + suffix;
    }
  }

  var repoPath = segments.join('/');
  if (!repoPath) {
    return repoPage + '/tree/' + encodeURIComponent(branch) + suffix;
  }
  if (isFolderPath(repoPath, trailingSlash)) {
    return repoPage + '/tree/' + encodeURIComponent(branch) + '/' +
      encodePath(repoPath) + suffix;
  }
  // Plain relative file links keep the fast raw URL, as before.
  return 'https://raw.githubusercontent.com/' + encodeURIComponent(owner) +
    '/' + encodeURIComponent(repo) + '/' + encodeURIComponent(branch) +
    '/' + encodePath(repoPath) + suffix;
}

function githubApiUrlFor(value) {
  var u;
  try { u = new URL(value); } catch (e) { return null; }
  if (!/^(www\.)?github\.com$/i.test(u.hostname)) return null;
  var parts = u.pathname.split('/').filter(Boolean).map(function (part) {
    try { return decodeURIComponent(part); } catch (e) { return part; }
  });
  var api = 'https://api.github.com';
  function enc(part) { return encodeURIComponent(part); }
  if (parts.length === 1) {
    return validOwner(parts[0]) ? api + '/users/' + enc(parts[0]) : null;
  }
  if (parts.length < 2 || !validOwner(parts[0])) return null;
  var repo = parts[1].replace(/\.git$/i, '');
  if (!validRepo(repo)) return null;
  var repoApi = api + '/repos/' + enc(parts[0]) + '/' + enc(repo);
  if (parts.length === 2) return repoApi;
  if ((parts[2] === 'issues' || parts[2] === 'pull') && /^\d+$/.test(parts[3] || '')) {
    return repoApi + '/issues/' + parts[3];
  }
  // Repository pages reached by parent-relative links such as ../../issues.
  // Fetching the github.com page itself is CORS-blocked from the browser,
  // so check the equivalent API list, which succeeds when the repo exists.
  var repoPages = { issues: '/issues', pulls: '/pulls', actions: '/actions',
    branches: '/branches', tags: '/tags', commits: '/commits',
    contributors: '/contributors', forks: '/forks',
    stargazers: '/stargazers', labels: '/labels', milestones: '/milestones' };
  if (repoPages[parts[2]] && (parts.length === 3 || parts[3] === 'new')) {
    return repoApi + repoPages[parts[2]];
  }
  if ((parts[2] === 'blob' || parts[2] === 'tree') && parts.length >= 4) {
    if (parts.length === 4) return repoApi + '/contents?ref=' + enc(parts[3]);
    var path = parts.slice(4).map(enc).join('/');
    return repoApi + '/contents/' + path + '?ref=' + enc(parts[3]);
  }
  if (parts[2] === 'releases' && parts[3] === 'tag' && parts[4]) {
    return repoApi + '/releases/tags/' + enc(parts.slice(4).join('/'));
  }
  if (parts[2] === 'releases' && parts[3] === 'latest') return repoApi + '/releases/latest'; if (parts[2] === 'releases') return repoApi + '/releases'; if (parts[2] === 'actions' && parts[3] === 'workflows' && parts[4]) return repoApi + '/actions/workflows/' + enc(parts[4]);
  return null;
}

function classifyStatus(status, redirected, ms) { var group;
  if (!status || typeof status !== 'number') group = 'unverifiable';
  if (status >= 200 && status < 300) group = redirected ? 'redirect' : 'ok';
  if (status >= 300 && status < 400) group = 'redirect';
  if ([401, 403, 405, 408, 425, 429, 451].indexOf(status) !== -1) {
    group = 'unverifiable';
  }
  if (!group) group = 'broken'; var labels = { ok: 'Working', redirect: 'Redirected', broken: 'Broken', unverifiable: 'Could not verify' }; return { group: group, label: labels[group], slow: ms > 3000 };
}

function summarize(results) {
  var s = { total: results.length, ok: 0, redirect: 0, broken: 0,
            unverifiable: 0, slow: 0, pass: false, verdict: 'NO LINKS' };
  results.forEach(function (r) { if (r.slow) s.slow++;
    if ((r.group || r.category) === 'ok') s.ok++;
    else if ((r.group || r.category) === 'redirect') s.redirect++;
    else if ((r.group || r.category) === 'unverifiable') s.unverifiable++;
    else s.broken++;
  });
  s.pass = s.total > 0 && s.broken === 0;
  if (s.broken > 0) s.verdict = 'FAIL';
  else if (s.unverifiable > 0) s.verdict = 'PASS WITH WARNINGS';
  else if (s.total > 0) s.verdict = 'PASS';
  return s;
}

// The copy report must name the repository that was actually checked, even
// if the input box was edited afterwards. The checked label (recorded when
// the check completed) always wins; the current input is only a fallback
// when no check has completed yet.
function reportRepoLabel(checkedLabel, inputValue) {
  if (checkedLabel && String(checkedLabel).trim()) return String(checkedLabel).trim();
  var parsed = parseRepoUrl(inputValue || '');
  if (parsed) return parsed.owner + '/' + parsed.repo;
  return String(inputValue || '').trim();
}

var Logic = { parseRepoUrl: parseRepoUrl, rawReadmeUrls: rawReadmeUrls,
  readmeApiUrl: readmeApiUrl, decodeBase64Utf8: decodeBase64Utf8,
  extractLinks: extractLinks, resolveLink: resolveLink,
  githubApiUrlFor: githubApiUrlFor, classifyStatus: classifyStatus,
  reportRepoLabel: reportRepoLabel,
  summarize: summarize };
if (typeof module !== 'undefined' && module.exports) module.exports = Logic;
if (typeof window !== 'undefined') window.Logic = Logic;
if (typeof window !== 'undefined') window.LinkCheckerLogic = Logic;
Logic.classify = classifyStatus;
Logic.buildReport = function (results, repoLabel) {
  var summary = summarize(results || []);
  var labels = { broken: 'Broken', unverifiable: 'Could not verify', redirect: 'Redirected', ok: 'Working' };
  var lines = [
    '# README link check' + (repoLabel ? ': ' + repoLabel : ''),
    '',
    'Verdict: ' + summary.verdict,
    'Total: ' + summary.total + ' | Working: ' + summary.ok + ' | Redirected: ' + summary.redirect + ' | Could not verify: ' + summary.unverifiable + ' | Broken: ' + summary.broken
  ];
  ['broken', 'unverifiable', 'redirect', 'ok'].forEach(function (group) {
    var items = (results || []).filter(function (result) { return (result.group || result.category) === group; });
    if (!items.length) return;
    lines.push('', '## ' + labels[group] + ' (' + items.length + ')');
    items.forEach(function (result) {
      var line = '- [' + result.status + '] ' + (result.resolved || result.url);
      if (result.note) line += ' - ' + result.note;
      lines.push(line);
    });
  });
  return lines.join('\n');
};
