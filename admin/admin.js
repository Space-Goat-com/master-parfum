/*
 * Master Parfums back-office.
 *
 * Edits the same files the game reads, with no server:
 *   question-bank/question-bank.json        structure + French (source) text
 *   app/content/translations/<lang>.json    card text per language
 *   app/i18n/<lang>.json                    interface strings per language
 *   app/app.config.json                     languages list
 *
 * On load, every translation overlay is merged into the bank with the game's
 * own MP.content.mergeOverlay, so each text is one { fr, en, es, … } object.
 * On export the opposite happens: the bank keeps the source language only and
 * each other language is written back to its overlay file. Nothing about the
 * file formats changes, so the game, the build script and Git diffs stay as
 * they are.
 *
 * Work is autosaved in this browser (localStorage). "Preview in game" opens
 * the game with the draft (app/?preview=1). "Export" downloads a zip with the
 * changed files laid out like the repository.
 */
(function () {
  'use strict';

  var DRAFT_KEY = 'masterparfum.backoffice.draft';
  var PREVIEW_KEY = 'masterparfum.preview';
  var TEXT_FIELDS = {
    quiz: ['question', 'hint', 'answer', 'explanation'],
    smell_challenge: ['prompt', 'answer'],
    create_perfume: ['targetLabel', 'subFamily'],
    _default: ['prompt', 'answer']
  };
  var FIELD_LABELS = { question: 'Question', hint: 'Hint', answer: 'Answer (as printed)', explanation: 'Did you know? (fun fact)',
    prompt: 'Card text', targetLabel: 'Target', subFamily: 'Sub-family' };
  var FORMATS = { multiple_choice: 'Multiple choice', true_false: 'True / false', yes_no: 'Yes / no', open: 'Open (table judges)' };
  var TF_LABELS = {
    true_false: { true: { fr: 'Vrai', en: 'True', es: 'Verdadero', it: 'Vero', de: 'Wahr' }, false: { fr: 'Faux', en: 'False', es: 'Falso', it: 'Falso', de: 'Falsch' } },
    yes_no: { yes: { fr: 'Oui', en: 'Yes', es: 'Sí', it: 'Sì', de: 'Ja' }, no: { fr: 'Non', en: 'No', es: 'No', it: 'No', de: 'Nein' } }
  };
  var STATUSES = ['playable', 'answer_only', 'missing'];

  var S = {
    opts: null, config: null, bank: null, ui: {}, meta: {}, source: '', dirty: false,
    tab: 'items', sel: null, showLangs: null,
    f: { q: '', type: '', category: '', level: '', status: '', flag: '', missing: '' }
  };

  /* ---------------- helpers ---------------- */
  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ESC[c]; }); }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function isLoc(v) { return MP.content.isLocalized(v); }
  function src() { return S.bank.sourceLanguage || 'fr'; }
  function langs() { return S.config.languages.map(function (l) { return l.code; }); }
  function langLabel(code) { var l = S.config.languages.filter(function (x) { return x.code === code; })[0]; return l ? l.label : code; }
  function txt(o, lang) { return o && typeof o === 'object' ? (o[lang] || '') : (o || ''); }
  function best(o) { if (!o || typeof o !== 'object') return o || ''; return o[src()] || o.en || Object.keys(o).map(function (k) { return o[k]; }).filter(Boolean)[0] || ''; }
  function items() { return Object.keys(S.bank.items).map(function (k) { return S.bank.items[k]; }); }
  function item(id) { return S.bank.items[id]; }
  function toast(msg) {
    var t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 2600);
  }
  function resolveUrl(rel) { return new URL(rel, new URL(S.opts.appBase, location.href)).href; }
  function mediaSrc(path) {
    if (/^(data:|https?:)/.test(path)) return path;
    var key = S.config.content.mediaBase + path, b = window.MP_ADMIN_BUNDLE;
    return b && b.media && b.media[key] ? b.media[key] : resolveUrl(key);
  }
  function fetchJSON(rel) {
    return fetch(resolveUrl(rel), { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw new Error(rel + ': HTTP ' + r.status); return r.json(); });
  }

  /* ---------------- loading ---------------- */
  function absorb(files, sourceLabel) {
    // files: { 'app.config.json': {...}, '<bank path>': {...}, '<translation path>': {...}, '<ui path>': {...} }
    var config = files['app.config.json'];
    var bank = clone(files[config.content.bank]);
    S.config = clone(config);
    S.meta = {}; S.ui = {};
    Object.keys(config.content.translations || {}).forEach(function (lang) {
      var ov = files[config.content.translations[lang]];
      if (!ov) return;
      S.meta[lang] = ov._meta || {};
      MP.content.mergeOverlay(bank, ov, lang);
    });
    config.languages.forEach(function (l) { S.ui[l.code] = clone(files[l.ui] || { _meta: { language: l.code } }); });
    bank.retiredIds = bank.retiredIds || [];
    S.bank = bank;
    S.source = sourceLabel;
    S.dirty = false;
    S.showLangs = [src()].concat(langs().filter(function (l) { return l !== src(); }).slice(0, 2));
  }

  function loadFromServer() {
    return fetchJSON('app.config.json').then(function (config) {
      var paths = [config.content.bank]
        .concat(Object.keys(config.content.translations || {}).map(function (k) { return config.content.translations[k]; }))
        .concat(config.languages.map(function (l) { return l.ui; }));
      return Promise.all(paths.map(function (p) { return fetchJSON(p).then(function (j) { return [p, j]; }, function () { return [p, null]; }); }))
        .then(function (pairs) {
          var files = { 'app.config.json': config };
          pairs.forEach(function (p) { if (p[1]) files[p[0]] = p[1]; });
          if (!files[config.content.bank]) throw new Error('question bank missing');
          return files;
        });
    });
  }

  function loadDraft() {
    try { return JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); } catch (e) { return null; }
  }
  function useDraft(d) {
    S.config = d.config; S.bank = d.bank; S.ui = d.ui; S.meta = d.meta || {};
    S.source = 'your unsaved draft (' + new Date(d.savedAt).toLocaleString() + ')';
    S.dirty = true;
    S.showLangs = d.showLangs || [src()].concat(langs().filter(function (l) { return l !== src(); }).slice(0, 2));
  }
  var saveTimer = null;
  function touch() {
    S.dirty = true;
    var d = $('.dirty'); if (d) d.textContent = '● unsaved changes (kept in this browser)';
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveDraft, 400);
  }
  function saveDraft() {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ savedAt: Date.now(), config: S.config, bank: S.bank, ui: S.ui, meta: S.meta, showLangs: S.showLangs }));
    } catch (e) { toast('Draft too large to keep in this browser: export to save your changes.'); }
  }

  /** Pick each uploaded JSON file's role from its content. */
  function loadFromUploads(fileList) {
    var reads = Array.prototype.map.call(fileList, function (f) {
      return f.text().then(function (t) { return { name: f.name, json: JSON.parse(t) }; });
    });
    return Promise.all(reads).then(function (list) {
      var config = (list.filter(function (x) { return x.json.languages && x.json.content; })[0] || {}).json;
      var bank = (list.filter(function (x) { return x.json.items && x.json.schemaVersion; })[0] || {}).json;
      if (!bank) throw new Error('Select at least question-bank.json.');
      config = config || { content: { bank: 'bank.json', translations: {}, mediaBase: '../question-bank/' }, languages: [{ code: bank.sourceLanguage || 'fr', label: bank.sourceLanguage || 'fr', ui: 'i18n/' + (bank.sourceLanguage || 'fr') + '.json' }] };
      var files = { 'app.config.json': config }; files[config.content.bank] = bank;
      list.forEach(function (x) {
        var lang = x.json._meta && x.json._meta.language;
        if (!lang || x.json === bank || x.json === config) return;
        var isUi = typeof x.json.tagline === 'string' || !x.json.items;
        if (isUi) {
          var l = config.languages.filter(function (y) { return y.code === lang; })[0];
          if (!l) { l = { code: lang, label: lang, ui: 'i18n/' + lang + '.json' }; config.languages.push(l); }
          files[l.ui] = x.json;
        } else {
          config.content.translations[lang] = config.content.translations[lang] || 'content/translations/' + lang + '.json';
          files[config.content.translations[lang]] = x.json;
          if (!config.languages.some(function (y) { return y.code === lang; })) config.languages.push({ code: lang, label: lang, ui: 'i18n/' + lang + '.json' });
        }
      });
      return files;
    });
  }

  /* ---------------- export ---------------- */
  function stripToSource(v, lang) {
    if (isLoc(v)) { var o = {}; o[lang] = v[lang] == null ? null : v[lang]; return o; }
    if (Array.isArray(v)) return v.map(function (x) { return stripToSource(x, lang); });
    if (v && typeof v === 'object') { var r = {}; Object.keys(v).forEach(function (k) { r[k] = stripToSource(v[k], lang); }); return r; }
    return v;
  }
  /** Inverse of MP.content.mergeOverlay: the strings of one language, same shape as the bank. */
  function extract(v, lang) {
    if (isLoc(v)) return v[lang] ? v[lang] : undefined;
    if (Array.isArray(v)) {
      if (!v.length || !v.every(function (e) { return e && typeof e === 'object' && 'id' in e; })) return undefined;
      var byId = {};
      v.forEach(function (e) {
        var x = extract(e, lang); if (x === undefined) return;
        var keys = Object.keys(x);
        byId[e.id] = keys.length === 1 && keys[0] === 'text' ? x.text : x;
      });
      return Object.keys(byId).length ? byId : undefined;
    }
    if (v && typeof v === 'object') {
      var o = {};
      Object.keys(v).forEach(function (k) { if (k.charAt(0) === '_') return; var x = extract(v[k], lang); if (x !== undefined) o[k] = x; });
      return Object.keys(o).length ? o : undefined;
    }
    return undefined;
  }
  function bankOut() {
    var b = stripToSource(S.bank, src());
    b.languages = [src()];
    return b;
  }
  function overlayOut(lang) {
    var meta = Object.assign({ language: lang, status: 'draft' }, S.meta[lang] || {});
    meta.language = lang;
    meta.baseBankVersion = S.bank.schemaVersion;
    meta.lastEdited = new Date().toISOString().slice(0, 10) + ' (back-office)';
    var o = { _meta: meta };
    ['levels', 'categories', 'facets', 'perfumeFamilies', 'cardTypes', 'booklet', 'items'].forEach(function (k) {
      var x = extract(S.bank[k], lang); if (x !== undefined) o[k] = x;
    });
    if (!o.items) o.items = {};
    return o;
  }
  function filesOut() {
    var c = S.config, out = {};
    out['app.config.json'] = c;
    out[c.content.bank] = bankOut();
    langs().filter(function (l) { return l !== src(); }).forEach(function (l) {
      c.content.translations[l] = c.content.translations[l] || 'content/translations/' + l + '.json';
      out[c.content.translations[l]] = overlayOut(l);
    });
    c.languages.forEach(function (l) { if (S.ui[l.code]) out[l.ui] = S.ui[l.code]; });
    return out;
  }
  function repoPath(appRel) {
    // paths in app.config.json are relative to app/
    var parts = ('app/' + appRel).split('/'), r = [];
    parts.forEach(function (p) { if (p === '..') r.pop(); else if (p && p !== '.') r.push(p); });
    return r.join('/');
  }

  /* Minimal zip writer (stored, no compression): enough for a handful of JSON files. */
  var CRC = (function () { var t = []; for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(b) { var c = 0xFFFFFFFF; for (var i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function zip(entries) {
    var enc = new TextEncoder(), chunks = [], central = [], offset = 0;
    function u16(v) { return [v & 255, (v >>> 8) & 255]; }
    function u32(v) { return [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255]; }
    entries.forEach(function (e) {
      var name = enc.encode(e.name), data = enc.encode(e.text), crc = crc32(data);
      var head = [].concat(u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(0), u16(0), u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0));
      chunks.push(new Uint8Array(head), name, data);
      central.push(new Uint8Array([].concat(u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(0), u16(0), u32(crc), u32(data.length), u32(data.length),
        u16(name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset))), name);
      offset += head.length + name.length + data.length;
    });
    var size = central.reduce(function (s, c) { return s + c.length; }, 0);
    var end = new Uint8Array([].concat(u32(0x06054b50), u16(0), u16(0), u16(entries.length), u16(entries.length), u32(size), u32(offset), u16(0)));
    return new Blob(chunks.concat(central, [end]), { type: 'application/zip' });
  }
  function download(blob, name) {
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function exportZip() {
    var files = filesOut();
    var entries = Object.keys(files).map(function (p) { return { name: repoPath(p), text: JSON.stringify(files[p], null, 2) + '\n' }; });
    entries.push({ name: 'BACK-OFFICE-EXPORT.txt', text: 'Exported from the Master Parfums back-office on ' + new Date().toISOString() +
      '.\nUnzip at the root of the repository (it replaces the files listed), then run:\n  python3 app/tools/build_standalone.py\nand commit.\n' });
    download(zip(entries), 'master-parfums-content-' + new Date().toISOString().slice(0, 10) + '.zip');
    toast('Zip downloaded. Unzip it at the root of the repository.');
  }
  function exportOne(path) {
    var files = filesOut();
    download(new Blob([JSON.stringify(files[path], null, 2) + '\n'], { type: 'application/json' }), repoPath(path).replace(/\//g, '__'));
  }
  function preview() {
    try {
      localStorage.setItem(PREVIEW_KEY, JSON.stringify({ files: filesOut(), savedAt: Date.now() }));
      window.open(S.opts.previewUrl, '_blank');
    } catch (e) { toast('Preview failed: ' + e.message); }
  }

  /* ---------------- checks ---------------- */
  function isTranslated(it, lang) {
    if (it.type === 'quiz') {
      if (!txt(it.question, lang)) return false;
      if (it.format === 'open') return !!txt(it.answer, lang);
      return (it.choices || []).every(function (c) { return txt(c.text, lang); });
    }
    if (it.type === 'smell_challenge') return !!txt(it.prompt, lang);
    if (it.type === 'create_perfume') return !!txt(it.targetLabel, lang);
    var f = (TEXT_FIELDS[it.type] || TEXT_FIELDS._default)[0];
    return !!txt(it[f], lang);
  }
  function issues(it) {
    var out = [], s = src();
    if (it.type === 'quiz') {
      if (!txt(it.question, s)) out.push('no question text (' + s + ')');
      if (it.format === 'open') { if (!txt(it.answer, s)) out.push('open question without answer'); }
      else {
        var ch = it.choices || [], ids = ch.map(function (c) { return c.id; });
        if (ch.length < 2) out.push('fewer than 2 choices');
        if (!it.correct || !it.correct.length) out.push('no correct answer ticked');
        (it.correct || []).forEach(function (c) { if (ids.indexOf(c) < 0) out.push('correct answer “' + c + '” is not a choice'); });
        if (ids.length !== new Set(ids).size) out.push('two choices share an id');
        ch.forEach(function (c) { if (!txt(c.text, s)) out.push('choice ' + c.id + ' has no text (' + s + ')'); });
      }
      if (!S.bank.categories[it.category]) out.push('unknown category');
      if (!S.bank.levels[it.level]) out.push('unknown level');
    }
    return out;
  }

  /* ---------------- rendering ---------------- */
  function render() {
    var root = $('#admin');
    root.innerHTML =
      '<header class="bar"><h1>Master Parfums · back-office</h1><span class="src">Loaded from ' + esc(S.source) + '</span>' +
      '<span class="dirty">' + (S.dirty ? '● unsaved changes (kept in this browser)' : '') + '</span>' +
      '<button data-a="open">Open files…</button><button data-a="reload">Discard draft</button>' +
      '<button data-a="preview">Preview in game</button><button class="primary" data-a="export">Export zip</button>' +
      '<input type="file" id="files" accept=".json,application/json" multiple hidden></header>' +
      '<nav class="tabs">' + [['items', 'Questions & cards'], ['facets', 'Facets (pens)'], ['booklet', 'Booklet chapters'], ['ui', 'Interface texts'], ['langs', 'Languages'], ['checks', 'Checks'], ['help', 'Help']]
        .map(function (t) { return '<button data-tab="' + t[0] + '"' + (S.tab === t[0] ? ' class="on"' : '') + '>' + t[1] + '</button>'; }).join('') + '</nav>' +
      '<main id="main"></main>';
    root.querySelectorAll('[data-tab]').forEach(function (b) { b.onclick = function () { S.tab = b.dataset.tab; render(); }; });
    root.querySelector('[data-a="export"]').onclick = exportZip;
    root.querySelector('[data-a="preview"]').onclick = preview;
    root.querySelector('[data-a="open"]').onclick = function () { $('#files').click(); };
    root.querySelector('[data-a="reload"]').onclick = function () {
      if (!confirm('Forget the changes kept in this browser and reload the published files?')) return;
      localStorage.removeItem(DRAFT_KEY); location.reload();
    };
    $('#files').onchange = function (e) {
      loadFromUploads(e.target.files).then(function (files) { absorb(files, 'your files'); touch(); render(); }, function (err) { alert(err.message); });
    };
    ({ items: renderItems, facets: renderFacets, booklet: renderBooklet, ui: renderUi, langs: renderLangs, checks: renderChecks, help: renderHelp })[S.tab]($('#main'));
  }

  function langPicker() {
    return '<div class="langs"><strong>Show:</strong>' + langs().map(function (l) {
      return '<label><input type="checkbox" data-show="' + l + '"' + (S.showLangs.indexOf(l) >= 0 ? ' checked' : '') + '> ' + esc(langLabel(l)) + '</label>';
    }).join('') + '</div>';
  }
  function bindLangPicker(el, rerender) {
    el.querySelectorAll('[data-show]').forEach(function (c) {
      c.onchange = function () {
        var l = c.dataset.show;
        S.showLangs = c.checked ? langs().filter(function (x) { return x === l || S.showLangs.indexOf(x) >= 0; }) : S.showLangs.filter(function (x) { return x !== l; });
        if (!S.showLangs.length) S.showLangs = [src()];
        rerender();
      };
    });
  }

  /* ----- questions & cards ----- */
  function filtered() {
    var f = S.f, q = f.q.toLowerCase();
    return items().filter(function (it) {
      if (f.type && it.type !== f.type) return false;
      if (f.category && it.category !== f.category) return false;
      if (f.level && it.level !== f.level) return false;
      if (f.status && it.status !== f.status) return false;
      if (f.flag === '_issues') { if (!issues(it).length) return false; }
      else if (f.flag && (it.flags || []).indexOf(f.flag) < 0) return false;
      if (f.missing && isTranslated(it, f.missing)) return false;
      if (q) {
        var hay = it.id + ' ' + JSON.stringify([it.question, it.prompt, it.answer, it.explanation, it.targetLabel, it.choices]).toLowerCase();
        if (hay.toLowerCase().indexOf(q) < 0) return false;
      }
      return true;
    });
  }
  function itemTitle(it) { return best(it.question || it.prompt || it.targetLabel) || it.id; }
  function itemColor(it) {
    if (it.type === 'quiz' && S.bank.categories[it.category]) return S.bank.categories[it.category].color;
    return ((S.config.cardTypeTiles || {})[it.type] || {}).color || '#999';
  }
  function listHtml() {
    var list = filtered();
    return '<p class="count">' + list.length + ' of ' + items().length + '</p><div class="list">' + list.map(function (it) {
      var bad = issues(it).length;
      var miss = S.showLangs.filter(function (l) { return !isTranslated(it, l); });
      return '<button class="row' + (it.id === S.sel ? ' on' : '') + '" data-id="' + esc(it.id) + '"><span class="dot" style="background:' + esc(itemColor(it)) + '"></span>' +
        esc(itemTitle(it).slice(0, 90)) + '<small>' + esc(it.id) + (it.status !== 'playable' ? ' <span class="tag warn">' + esc(it.status) + '</span>' : '') +
        (bad ? ' <span class="tag bad">' + bad + ' issue' + (bad > 1 ? 's' : '') + '</span>' : '') +
        miss.map(function (l) { return ' <span class="tag">no ' + esc(l) + '</span>'; }).join('') + '</small></button>';
    }).join('') + '</div>';
  }
  function opt(v, label, cur) { return '<option value="' + esc(v) + '"' + (v === cur ? ' selected' : '') + '>' + esc(label) + '</option>'; }
  function renderItems(main) {
    var f = S.f, b = S.bank;
    var types = Object.keys(b.cardTypes), flags = {};
    items().forEach(function (it) { (it.flags || []).forEach(function (x) { flags[x] = 1; }); });
    main.innerHTML = '<div class="cols"><div class="panel">' +
      '<div class="filters">' +
      '<input class="wide" type="text" data-f="q" placeholder="Search text or id…" value="' + esc(f.q) + '">' +
      '<select data-f="type">' + opt('', 'All card types', f.type) + types.map(function (t) { return opt(t, best(b.cardTypes[t].name) || t, f.type); }).join('') + '</select>' +
      '<select data-f="category">' + opt('', 'All categories', f.category) + Object.keys(b.categories).map(function (c) { return opt(c, best(b.categories[c].name), f.category); }).join('') + '</select>' +
      '<select data-f="level">' + opt('', 'All levels', f.level) + Object.keys(b.levels).map(function (l) { return opt(l, best(b.levels[l].name), f.level); }).join('') + '</select>' +
      '<select data-f="status">' + opt('', 'Any status', f.status) + STATUSES.map(function (s) { return opt(s, s, f.status); }).join('') + '</select>' +
      '<select data-f="flag">' + opt('', 'Any flag', f.flag) + opt('_issues', '⚠ Has issues', f.flag) + Object.keys(flags).sort().map(function (x) { return opt(x, x, f.flag); }).join('') + '</select>' +
      '<select data-f="missing">' + opt('', 'Any translation', f.missing) + langs().map(function (l) { return opt(l, 'Missing in ' + langLabel(l), f.missing); }).join('') + '</select>' +
      '</div><button class="primary" data-a="new">+ New question or card</button><div id="list">' + listHtml() + '</div></div>' +
      '<div class="panel editor" id="editor"></div></div>';
    main.querySelectorAll('[data-f]').forEach(function (el) {
      el.oninput = function () { S.f[el.dataset.f] = el.value; $('#list').innerHTML = listHtml(); bindList(); };
    });
    main.querySelector('[data-a="new"]').onclick = newItemDialog;
    bindList();
    renderEditor();
  }
  function bindList() {
    document.querySelectorAll('#list [data-id]').forEach(function (b) {
      b.onclick = function () { S.sel = b.dataset.id; document.querySelectorAll('#list .row.on').forEach(function (r) { r.classList.remove('on'); }); b.classList.add('on'); renderEditor(); };
    });
  }
  var listTimer = null;
  function refreshListSoon() {
    clearTimeout(listTimer);
    listTimer = setTimeout(function () { var l = $('#list'); if (l) { var top = $('#list .list') ? $('#list .list').scrollTop : 0; l.innerHTML = listHtml(); bindList(); if ($('#list .list')) $('#list .list').scrollTop = top; } }, 500);
  }

  function textRow(field, obj, label, multiline) {
    return '<tr><th class="field">' + esc(label || FIELD_LABELS[field] || field) + '</th>' + S.showLangs.map(function (l) {
      var optional = field === 'hint' || field === 'explanation';
      var v = txt(obj, l), missing = !v && (l === src() ? !optional : !!txt(obj, src()));
      return '<td><textarea rows="' + (multiline ? 3 : 1) + '" data-t="' + esc(field) + '" data-l="' + l + '"' + (missing ? ' class="missing"' : '') + '>' + esc(v) + '</textarea></td>';
    }).join('') + '</tr>';
  }
  function head(extra) {
    return '<tr><th class="field"></th>' + (extra && extra.pre || '') + S.showLangs.map(function (l) { return '<th>' + esc(langLabel(l)) + (l === src() ? ' (source)' : '') + '</th>'; }).join('') + (extra && extra.post || '') + '</tr>';
  }

  function renderEditor() {
    var ed = $('#editor'); if (!ed) return;
    var it = item(S.sel);
    if (!it) { ed.innerHTML = '<p class="help">Select a question or card on the left, or create a new one.</p>' + langPicker(); bindLangPicker(ed, renderEditor); return; }
    var b = S.bank, fields = TEXT_FIELDS[it.type] || TEXT_FIELDS._default;
    var probs = issues(it);
    var h = '<h2>' + esc(it.id) + '</h2>' + (probs.length ? '<p class="tag bad" style="font-size:12px">⚠ ' + esc(probs.join(' · ')) + '</p>' : '') +
      '<div class="meta">' +
      '<div><label>Card type</label><input type="text" value="' + esc(best(b.cardTypes[it.type] && b.cardTypes[it.type].name) || it.type) + '" disabled></div>' +
      (it.type === 'quiz' ?
        '<div><label>Category</label><select data-m="category">' + Object.keys(b.categories).map(function (c) { return opt(c, best(b.categories[c].name), it.category); }).join('') + '</select></div>' +
        '<div><label>Level</label><select data-m="level">' + Object.keys(b.levels).map(function (l) { return opt(l, best(b.levels[l].name) + ' (' + b.levels[l].points + ' pt)', it.level); }).join('') + '</select></div>' +
        '<div><label>Format</label><select data-m="format">' + Object.keys(FORMATS).map(function (k) { return opt(k, FORMATS[k], it.format); }).join('') + '</select></div>' : '') +
      '<div><label>Status (only “playable” is dealt)</label><select data-m="status">' + STATUSES.map(function (s) { return opt(s, s, it.status); }).join('') + '</select></div>' +
      '<div><label>Flags (comma separated)</label><input type="text" data-m="flags" value="' + esc((it.flags || []).join(', ')) + '"></div>' +
      '</div>' + langPicker();

    h += '<h3>Texts</h3><table class="tx">' + head() + fields.map(function (fl) { return textRow(fl, it[fl], null, fl === 'explanation' || fl === 'prompt' || fl === 'question'); }).join('') + '</table>';

    if (it.type === 'quiz' && it.format !== 'open') {
      var tf = it.format === 'true_false' || it.format === 'yes_no';
      h += '<h3>Choices and correct answer</h3><table class="tx">' + head({ pre: '<th class="ok">Correct</th>', post: tf ? '' : '<th class="act"></th>' }) +
        (it.choices || []).map(function (c) {
          var ok = (it.correct || []).indexOf(c.id) >= 0;
          return '<tr><th class="field">' + esc(c.id) + '</th><td class="ok"><input type="' + (tf ? 'radio' : 'checkbox') + '" name="correct" data-correct="' + esc(c.id) + '"' + (ok ? ' checked' : '') + '></td>' +
            S.showLangs.map(function (l) {
              var v = txt(c.text, l);
              return '<td><input type="text" data-ch="' + esc(c.id) + '" data-l="' + l + '" value="' + esc(v) + '"' + (!v ? ' class="missing"' : '') + '></td>';
            }).join('') + (tf ? '' : '<td class="act"><button class="small danger" data-delch="' + esc(c.id) + '" title="Remove this choice">✕</button></td>') + '</tr>';
        }).join('') + '</table>' + (tf ? '' : '<p><button class="small" data-a="addch">+ Add a choice</button> <span class="help">Tick several boxes when more than one answer is accepted.</span></p>');
    }

    var m = it.media || {};
    h += '<h3>Picture</h3><div class="media">' + (m.image ? '<img src="' + esc(mediaSrc(m.image)) + '" alt="">' : '<p class="help">No picture.</p>') +
      '<div class="meta"><div><label>Credit</label><input type="text" data-media="credit" value="' + esc(m.credit || '') + '"></div>' +
      '<div><label>File (in question-bank/)</label><input type="text" data-media="image" value="' + esc(/^data:/.test(m.image || '') ? '(uploaded picture)' : (m.image || '')) + '"></div></div>' +
      '<button class="small" data-a="img">Upload a picture…</button> ' + (m.image ? '<button class="small danger" data-a="noimg">Remove picture</button>' : '') +
      '<input type="file" id="imgfile" accept="image/*" hidden></div>';

    if (it.type !== 'quiz') {
      var other = {}; Object.keys(it).forEach(function (k) { if (['id', 'type', 'status', 'flags', 'media'].indexOf(k) < 0 && fields.indexOf(k) < 0 && !isLoc(it[k])) other[k] = it[k]; });
      h += '<h3>Other fields (JSON)</h3><p class="help">Pens, expected facets and the like. Edit with care: the change is applied when you leave the box.</p>' +
        '<textarea data-raw rows="8" style="font-family:monospace">' + esc(JSON.stringify(other, null, 2)) + '</textarea>';
    }
    h += '<div class="actions"><button data-a="dup">Duplicate</button><button class="danger" data-a="del">Delete</button></div>';
    ed.innerHTML = h;
    bindEditor(ed, it);
  }

  function setTf(it, fmt) {
    var labels = TF_LABELS[fmt];
    it.choices = Object.keys(labels).map(function (id) {
      var old = (it.choices || []).filter(function (c) { return c.id === id; })[0];
      return { id: id, text: old ? old.text : clone(labels[id]) };
    });
    var first = Object.keys(labels)[0];
    if (!it.correct || it.correct.length !== 1 || !labels[it.correct[0]]) it.correct = [first];
  }

  function bindEditor(ed, it) {
    bindLangPicker(ed, renderEditor);
    ed.querySelectorAll('[data-t]').forEach(function (el) {
      el.oninput = function () {
        var f = el.dataset.t, l = el.dataset.l;
        if (!it[f] || typeof it[f] !== 'object') { it[f] = {}; it[f][src()] = null; }
        it[f][l] = el.value || null;
        el.classList.toggle('missing', !el.value);
        touch(); refreshListSoon();
      };
    });
    ed.querySelectorAll('[data-ch]').forEach(function (el) {
      el.oninput = function () {
        var c = it.choices.filter(function (x) { return x.id === el.dataset.ch; })[0];
        c.text = c.text || {}; c.text[el.dataset.l] = el.value || null;
        el.classList.toggle('missing', !el.value);
        touch(); refreshListSoon();
      };
    });
    ed.querySelectorAll('[data-correct]').forEach(function (el) {
      el.onchange = function () {
        if (el.type === 'radio') it.correct = [el.dataset.correct];
        else it.correct = Array.prototype.filter.call(ed.querySelectorAll('[data-correct]'), function (x) { return x.checked; }).map(function (x) { return x.dataset.correct; });
        touch(); refreshListSoon(); renderEditorKeepScroll();
      };
    });
    ed.querySelectorAll('[data-delch]').forEach(function (el) {
      el.onclick = function () {
        var id = el.dataset.delch;
        it.choices = it.choices.filter(function (c) { return c.id !== id; });
        it.correct = (it.correct || []).filter(function (c) { return c !== id; });
        touch(); refreshListSoon(); renderEditorKeepScroll();
      };
    });
    var add = ed.querySelector('[data-a="addch"]');
    if (add) add.onclick = function () {
      var used = (it.choices || []).map(function (c) { return c.id; });
      var id = 'abcdefghijklmnop'.split('').filter(function (x) { return used.indexOf(x) < 0; })[0];
      it.choices = (it.choices || []).concat([{ id: id, text: (function () { var o = {}; o[src()] = null; return o; })() }]);
      touch(); renderEditorKeepScroll();
    };
    ed.querySelectorAll('[data-m]').forEach(function (el) {
      el.onchange = function () {
        var k = el.dataset.m;
        if (k === 'flags') it.flags = el.value.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
        else if (k === 'format') {
          var fmt = el.value; it.format = fmt;
          if (fmt === 'open') { it.choices = null; it.correct = null; }
          else if (TF_LABELS[fmt]) setTf(it, fmt);
          else if (!it.choices || it.choices.some(function (c) { return c.id === 'true' || c.id === 'yes'; })) {
            it.choices = ['a', 'b', 'c'].map(function (id) { var o = {}; o[src()] = null; return { id: id, text: o }; }); it.correct = [];
          }
        } else it[k] = el.value;
        touch(); refreshListSoon(); renderEditorKeepScroll();
      };
    });
    ed.querySelectorAll('[data-media]').forEach(function (el) {
      el.onchange = function () {
        if (el.value === '(uploaded picture)') return;
        it.media = it.media || { image: null, credit: null, note: null };
        it.media[el.dataset.media] = el.value || null;
        if (!it.media.image && !it.media.credit) it.media = null;
        touch(); renderEditorKeepScroll();
      };
    });
    ed.querySelector('[data-a="img"]').onclick = function () { $('#imgfile').click(); };
    $('#imgfile').onchange = function (e) {
      var file = e.target.files[0]; if (!file) return;
      shrinkImage(file, 700).then(function (dataUrl) {
        it.media = it.media || { image: null, credit: null, note: null };
        it.media.image = dataUrl; touch(); renderEditorKeepScroll();
      });
    };
    var noimg = ed.querySelector('[data-a="noimg"]');
    if (noimg) noimg.onclick = function () { it.media = null; touch(); renderEditorKeepScroll(); };
    var raw = ed.querySelector('[data-raw]');
    if (raw) raw.onchange = function () {
      try {
        var o = JSON.parse(raw.value);
        Object.keys(it).forEach(function (k) { if (['id', 'type', 'status', 'flags', 'media'].indexOf(k) < 0 && !isLoc(it[k]) && (TEXT_FIELDS[it.type] || TEXT_FIELDS._default).indexOf(k) < 0) delete it[k]; });
        Object.keys(o).forEach(function (k) { if (k !== 'id' && k !== 'type') it[k] = o[k]; });
        raw.style.borderColor = ''; touch();
      } catch (err) { raw.style.borderColor = 'var(--bad)'; toast('Not valid JSON: ' + err.message); }
    };
    ed.querySelector('[data-a="dup"]').onclick = function () {
      var copy = clone(it); copy.id = nextId(it.type, it.category, it.level); copy.flags = (copy.flags || []).filter(function (f) { return f !== 'duplicate_text'; });
      copy.source = { file: 'original', page: null, side: null };
      delete copy.printedCard; if (copy.type === 'quiz') copy.printedCard = copy.id.replace(/-l\d+$/, '');
      S.bank.items[copy.id] = copy; S.sel = copy.id; touch(); render();
      toast('Copied as ' + copy.id);
    };
    ed.querySelector('[data-a="del"]').onclick = function () {
      if (!confirm('Delete ' + it.id + '? Its id will not be reused, so saved scores and translations stay valid.')) return;
      delete S.bank.items[it.id];
      if (S.bank.retiredIds.indexOf(it.id) < 0) S.bank.retiredIds.push(it.id);
      S.sel = null; touch(); render();
    };
  }
  function renderEditorKeepScroll() { var y = window.scrollY; renderEditor(); window.scrollTo(0, y); }

  function shrinkImage(file, max) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () {
        var k = Math.min(1, max / Math.max(img.width, img.height));
        var c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.85)); URL.revokeObjectURL(img.src);
      };
      img.onerror = reject;
      img.src = URL.createObjectURL(file);
    });
  }

  function taken(id) { return !!S.bank.items[id] || S.bank.retiredIds.indexOf(id) >= 0; }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function nextId(type, category, level) {
    var n = 1, id;
    if (type === 'quiz') { do { id = 'quiz-' + category + '-' + pad(n) + '-' + level; n++; } while (taken(id)); return id; }
    var prefix = type === 'smell_challenge' ? 'smell' : type === 'create_perfume' ? 'create-custom' : type;
    do { id = prefix + '-' + pad(n); n++; } while (taken(id));
    return id;
  }
  function newItemDialog() {
    var b = S.bank;
    var m = document.createElement('div'); m.className = 'modal';
    m.innerHTML = '<div class="panel"><h3 style="margin:0">New question or card</h3>' +
      '<label>Card type<select id="nt">' + Object.keys(b.cardTypes).map(function (t) { return opt(t, best(b.cardTypes[t].name) || t, 'quiz'); }).join('') + '</select></label>' +
      '<div id="nq"><label>Category<select id="nc">' + Object.keys(b.categories).map(function (c) { return opt(c, best(b.categories[c].name), S.f.category); }).join('') + '</select></label>' +
      '<label>Level<select id="nl">' + Object.keys(b.levels).map(function (l) { return opt(l, best(b.levels[l].name), S.f.level || 'l1'); }).join('') + '</select></label>' +
      '<label>Format<select id="nf">' + Object.keys(FORMATS).map(function (k) { return opt(k, FORMATS[k], 'multiple_choice'); }).join('') + '</select></label></div>' +
      '<p class="help" id="nid"></p><div class="actions"><button class="primary" id="ok">Create</button><button id="cancel">Cancel</button></div></div>';
    document.body.appendChild(m);
    function upd() {
      var t = $('#nt', m).value; $('#nq', m).hidden = t !== 'quiz';
      $('#nid', m).textContent = 'New id: ' + nextId(t, $('#nc', m).value, $('#nl', m).value);
    }
    m.querySelectorAll('select').forEach(function (s) { s.onchange = upd; }); upd();
    $('#cancel', m).onclick = function () { m.remove(); };
    $('#ok', m).onclick = function () {
      var t = $('#nt', m).value, s = src(), L = function () { var o = {}; o[s] = null; return o; };
      var it = { id: nextId(t, $('#nc', m).value, $('#nl', m).value), type: t, status: 'playable', flags: [], source: { file: 'original', page: null, side: null }, media: null };
      if (t === 'quiz') {
        Object.assign(it, { category: $('#nc', m).value, level: $('#nl', m).value, format: $('#nf', m).value,
          question: L(), hint: null, answer: L(), explanation: L(), choices: null, correct: null });
        it.printedCard = it.id.replace(/-l\d+$/, '');
        if (TF_LABELS[it.format]) setTf(it, it.format);
        else if (it.format === 'multiple_choice') { it.choices = ['a', 'b', 'c'].map(function (id) { return { id: id, text: L() }; }); it.correct = []; }
      } else (TEXT_FIELDS[t] || TEXT_FIELDS._default).forEach(function (f) { it[f] = L(); });
      S.bank.items[it.id] = it; S.sel = it.id; S.f.q = ''; m.remove(); touch(); render();
    };
  }

  /* ----- facets (the 12 scented pens, one booklet page each) ----- */
  /** Rows of LocalizedText fields × shown languages, bound to obj[field][lang]. */
  function locRows(fields, obj, ref) {
    return fields.map(function (fd) {
      return '<tr><th class="field">' + esc(fd[1]) + '</th>' + S.showLangs.map(function (l) {
        var v = txt(obj[fd[0]], l), missing = !v && (l === src() ? !fd[3] : !!txt(obj[fd[0]], src()));
        return '<td><textarea rows="' + (fd[2] || 1) + '" data-loc="' + esc(ref) + '" data-ff="' + fd[0] + '" data-l="' + l + '"' + (missing ? ' class="missing"' : '') + '>' + esc(v) + '</textarea></td>';
      }).join('') + '</tr>';
    }).join('');
  }
  function bindLocRows(main, lookup) {
    main.querySelectorAll('[data-loc]').forEach(function (el) {
      el.oninput = function () {
        var x = lookup(el.dataset.loc), fd = el.dataset.ff, l = el.dataset.l;
        if (!x[fd] || typeof x[fd] !== 'object') { x[fd] = {}; x[fd][src()] = null; }
        x[fd][l] = el.value || null;
        el.classList.toggle('missing', !el.value); touch();
      };
    });
  }
  var MARKUP_HELP = 'A blank line starts a new paragraph. <code>## Title</code> sub-heading, <code>- item</code> list, <code>&gt; quote</code>, <code>**bold**</code>, <code>*italic*</code>, <code>| a | b |</code> table rows, <code>[[image:key]]</code> a picture of the chapter, <code>[[widget:pyramid]]</code> the 12 facets as a pyramid.';
  function renderFacets(main) {
    var f = S.bank.facets, keys = Object.keys(f).sort(function (a, b) { return f[a].pen - f[b].pen; });
    var fields = [['name', 'Name', 1], ['title', 'Page title', 1], ['lead', 'Introduction (bold)', 3], ['intro', 'Text under the photo', 3, true],
      ['ingredients', 'Ingredients', 5], ['usage', 'How it is used', 8], ['words', 'Words to describe it', 2], ['footnote', 'Footnote (*)', 3, true]];
    main.innerHTML = '<div class="panel"><p class="help">The page players open from “The 12 facets” (booklet pages 24–35). ' + MARKUP_HELP + '</p>' +
      langPicker() + keys.map(function (k) {
        var x = f[k];
        return '<h3>Pen ' + x.pen + ' · ' + esc(best(x.name)) + ' <small>(' + esc(k) + ')</small></h3>' +
          '<div class="meta" style="max-width:760px"><div><label>Booklet page</label><input type="number" min="1" data-fp="' + esc(k) + '" value="' + esc(x.bookletPage || '') + '"></div>' +
          '<div><label>Pyramid</label><select data-fy="' + esc(k) + '">' + [['', '—'], ['top', 'Top note'], ['heart', 'Heart note'], ['base', 'Base note']].map(function (o) {
            return '<option value="' + o[0] + '"' + ((x.pyramid || '') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>' +
          '<div><label>Photo (path in question-bank/)</label><input type="text" data-fi="' + esc(k) + '" value="' + esc(x.image || '') + '"></div></div>' +
          '<table class="tx">' + head() + locRows(fields, x, k) + '</table>';
      }).join('') + '</div>';
    bindLangPicker(main, function () { renderFacets(main); });
    bindLocRows(main, function (k) { return f[k]; });
    main.querySelectorAll('[data-fp]').forEach(function (el) {
      el.oninput = function () { var n = parseInt(el.value, 10); if (n > 0) f[el.dataset.fp].bookletPage = n; else delete f[el.dataset.fp].bookletPage; touch(); };
    });
    main.querySelectorAll('[data-fy]').forEach(function (el) { el.onchange = function () { if (el.value) f[el.dataset.fy].pyramid = el.value; else delete f[el.dataset.fy].pyramid; touch(); }; });
    main.querySelectorAll('[data-fi]').forEach(function (el) { el.oninput = function () { if (el.value) f[el.dataset.fi].image = el.value; else delete f[el.dataset.fi].image; touch(); }; });
  }

  /* ----- booklet chapters (first pages of the booklet) ----- */
  function renderBooklet(main) {
    var chs = (S.bank.booklet && S.bank.booklet.chapters) || [];
    var byId = function (id) { return chs.filter(function (c) { return c.id === id; })[0]; };
    main.innerHTML = '<div class="panel"><p class="help">The chapters shown under “The booklet”, in this order. ' + MARKUP_HELP +
      ' Picture captions (alt text) are read aloud by screen readers. Labels are the words written over a diagram.</p>' + langPicker() + chs.map(function (ch) {
        var imgs = ch.images || {};
        return '<h3>' + esc(best(ch.title)) + ' <small>(' + esc(ch.id) + ', p. ' + esc(ch.pages || '') + ')</small></h3>' +
          '<table class="tx">' + head() + locRows([['title', 'Title', 1], ['text', 'Text', 18]], ch, ch.id) +
          Object.keys(imgs).map(function (k) {
            return locRows([['alt', 'Picture “' + k + '” (' + imgs[k].src + ')', 2]], imgs[k], ch.id + '::' + k) +
              (imgs[k].labels || []).map(function (lb) { return locRows([['text', 'Label on “' + k + '”: ' + lb.id, 1]], lb, ch.id + '::' + k + '::' + lb.id); }).join('');
          }).join('') +
          '</table>';
      }).join('') + '</div>';
    bindLangPicker(main, function () { renderBooklet(main); });
    bindLocRows(main, function (ref) {
      var p = ref.split('::'), ch = byId(p[0]);
      if (p[2]) return ch.images[p[1]].labels.filter(function (lb) { return lb.id === p[2]; })[0];
      return p[1] ? ch.images[p[1]] : ch;
    });
  }

  /* ----- interface texts ----- */
  function renderUi(main) {
    var base = S.ui.en || S.ui[src()] || {};
    var keys = Object.keys(base).filter(function (k) { return k.charAt(0) !== '_'; });
    langs().forEach(function (l) { Object.keys(S.ui[l] || {}).forEach(function (k) { if (k.charAt(0) !== '_' && keys.indexOf(k) < 0) keys.push(k); }); });
    main.innerHTML = '<div class="panel"><p class="help">Buttons, titles and messages of the game. <code>{name}</code>-style placeholders must stay as they are. An empty box falls back to English.</p>' +
      langPicker() + '<input type="text" id="uiq" placeholder="Filter…" style="max-width:300px">' +
      '<table class="tx">' + head() + keys.map(function (k) {
        return '<tr data-key="' + esc(k) + '"><th class="field" title="' + esc(k) + '">' + esc(k) + '</th>' + S.showLangs.map(function (l) {
          var v = (S.ui[l] || {})[k] || '';
          return '<td><textarea rows="1" data-ui="' + esc(k) + '" data-l="' + l + '"' + (!v ? ' class="missing"' : '') + '>' + esc(v) + '</textarea></td>';
        }).join('') + '</tr>';
      }).join('') + '</table></div>';
    bindLangPicker(main, function () { renderUi(main); });
    main.querySelectorAll('[data-ui]').forEach(function (el) {
      el.oninput = function () {
        var l = el.dataset.l; S.ui[l] = S.ui[l] || { _meta: { language: l } };
        if (el.value) S.ui[l][el.dataset.ui] = el.value; else delete S.ui[l][el.dataset.ui];
        el.classList.toggle('missing', !el.value); touch();
      };
    });
    $('#uiq').oninput = function () {
      var q = this.value.toLowerCase();
      main.querySelectorAll('tr[data-key]').forEach(function (tr) { tr.hidden = q && tr.textContent.toLowerCase().indexOf(q) < 0 && tr.dataset.key.toLowerCase().indexOf(q) < 0 &&
        !Array.prototype.some.call(tr.querySelectorAll('textarea'), function (t) { return t.value.toLowerCase().indexOf(q) >= 0; }); });
    };
  }

  /* ----- languages ----- */
  function coverageRows() {
    var playable = items().filter(function (it) { return it.status === 'playable'; });
    return langs().map(function (l) {
      var done = playable.filter(function (it) { return isTranslated(it, l); }).length;
      var uiBase = Object.keys(S.ui.en || {}).filter(function (k) { return k.charAt(0) !== '_'; });
      var uiDone = uiBase.filter(function (k) { return (S.ui[l] || {})[k]; }).length;
      return '<tr><td>' + esc(langLabel(l)) + ' (' + l + ')</td><td>' + done + ' / ' + playable.length + '</td><td>' + uiDone + ' / ' + uiBase.length + '</td></tr>';
    }).join('');
  }
  function renderLangs(main) {
    main.innerHTML = '<div class="panel"><h3 style="margin-top:0">Languages in the game</h3>' +
      '<table class="cov"><tr><th>Language</th><th>Playable cards translated</th><th>Interface texts</th></tr>' + coverageRows() + '</table>' +
      '<table class="tx" style="max-width:700px"><tr><th>Code</th><th>Name shown in the menu</th><th>Interface file</th><th>Card text file</th></tr>' +
      S.config.languages.map(function (l, i) {
        return '<tr><td>' + esc(l.code) + '</td><td><input type="text" data-label="' + i + '" value="' + esc(l.label) + '"></td><td>' + esc(l.ui) + '</td><td>' +
          esc(l.code === src() ? '(question bank)' : (S.config.content.translations[l.code] || 'content/translations/' + l.code + '.json')) + '</td></tr>';
      }).join('') + '</table>' +
      '<h3>Add a language</h3><div class="meta" style="max-width:520px"><div><label>Code (ISO 639-1, for example pt, ja)</label><input type="text" id="lc" maxlength="3"></div>' +
      '<div><label>Name in that language (for example Português)</label><input type="text" id="ll"></div></div><button class="primary" id="addlang">Add language</button>' +
      '<p class="help">The new language appears in every editor column. Untranslated cards fall back to English, then French, with a small badge, and the setup screen offers “only translated cards”. Rule names (Classic, Sprint…) are in <code>app/rules/*.json</code>.</p></div>';
    main.querySelectorAll('[data-label]').forEach(function (el) { el.oninput = function () { S.config.languages[+el.dataset.label].label = el.value; touch(); }; });
    $('#addlang').onclick = function () {
      var code = $('#lc').value.trim().toLowerCase(), label = $('#ll').value.trim();
      if (!/^[a-z]{2,3}$/.test(code)) { toast('Use a 2 or 3 letter code.'); return; }
      if (langs().indexOf(code) >= 0) { toast('Already there.'); return; }
      S.config.languages.push({ code: code, label: label || code, ui: 'i18n/' + code + '.json' });
      S.config.content.translations[code] = 'content/translations/' + code + '.json';
      S.ui[code] = { _meta: { language: code, note: 'UI strings only.' } };
      S.meta[code] = { language: code, status: 'draft' };
      S.showLangs = [src(), code];
      touch(); render(); toast(langLabel(code) + ' added.');
    };
  }

  /* ----- checks ----- */
  function renderChecks(main) {
    var list = items().map(function (it) { return { it: it, p: issues(it) }; }).filter(function (x) { return x.p.length; });
    var counts = {};
    items().forEach(function (it) { var k = it.type + (it.category ? ' · ' + best(S.bank.categories[it.category] && S.bank.categories[it.category].name) : ''); counts[k] = counts[k] || { all: 0, play: 0 }; counts[k].all++; if (it.status === 'playable') counts[k].play++; });
    main.innerHTML = '<div class="panel"><h3 style="margin-top:0">Content</h3><table class="cov"><tr><th>Deck</th><th>Items</th><th>Playable</th></tr>' +
      Object.keys(counts).sort().map(function (k) { return '<tr><td>' + esc(k) + '</td><td>' + counts[k].all + '</td><td>' + counts[k].play + '</td></tr>'; }).join('') + '</table>' +
      '<h3>Translations</h3><table class="cov"><tr><th>Language</th><th>Playable cards translated</th><th>Interface texts</th></tr>' + coverageRows() + '</table>' +
      '<h3>Problems (' + list.length + ')</h3>' + (list.length ? '<ul class="issues">' + list.map(function (x) {
        return '<li><a data-go="' + esc(x.it.id) + '">' + esc(x.it.id) + '</a>: ' + esc(x.p.join(' · ')) + '</li>'; }).join('') + '</ul>' : '<p>None. Every question has its text, its choices and a right answer.</p>') +
      '</div>';
    main.querySelectorAll('[data-go]').forEach(function (a) { a.onclick = function () { S.sel = a.dataset.go; S.tab = 'items'; render(); }; });
  }

  function renderHelp(main) {
    main.innerHTML = '<div class="panel help"><h3 style="margin-top:0">How it works</h3>' +
      '<ol><li><strong>Edit</strong> questions, right answers, fun facts and translations in “Questions & cards”, and buttons and messages in “Interface texts”. Every change is kept in this browser straight away.</li>' +
      '<li><strong>Preview in game</strong> opens the game with your changes, without publishing anything.</li>' +
      '<li><strong>Export zip</strong> downloads the content files laid out like the repository: <code>question-bank/question-bank.json</code>, <code>app/content/translations/*.json</code>, <code>app/i18n/*.json</code> and <code>app/app.config.json</code>. Unzip it at the root of the repository, run <code>python3 app/tools/build_standalone.py</code> to refresh the single-file version, and commit. On GitHub, pushing to main republishes the site.</li></ol>' +
      '<h3>Good to know</h3><ul>' +
      '<li>French is the source language and stays in the question bank. Every other language lives in its own file, so translators can work in parallel.</li>' +
      '<li>Only items with status <em>playable</em> are dealt. A quiz question needs a question and either 2+ choices with at least one ticked, or the “open” format with an answer.</li>' +
      '<li>“Open” questions (riddles such as “Je suis…”) have no choices: the player answers out loud and the table judges after “Show the answer”.</li>' +
      '<li>Deleted ids are never reused (they are listed in <code>retiredIds</code>), so saved games and translations stay valid.</li>' +
      '<li>Uploaded pictures are stored inside the question bank (small JPEG). For print-quality pictures, put the file in <code>question-bank/media/</code> and type its path instead.</li>' +
      '<li>“Open files…” lets you work without a web server: select question-bank.json plus any translation, interface and app.config.json files.</li></ul></div>';
  }

  /* ---------------- start ---------------- */
  function start(opts) {
    S.opts = opts;
    var draft = loadDraft();
    var bundled = window.MP_ADMIN_BUNDLE;
    var getFiles = bundled ? Promise.resolve(clone(bundled.files)) : loadFromServer();
    getFiles.then(function (files) {
      absorb(files, bundled ? 'the files built into this page' : 'the published files');
      if (draft && confirm('You have unsaved back-office changes from ' + new Date(draft.savedAt).toLocaleString() + '. Continue with them?\n\nOK: continue with your draft. Cancel: start from the published files (the draft is discarded).')) useDraft(draft);
      else if (draft) localStorage.removeItem(DRAFT_KEY);
      render();
    }, function (err) {
      if (draft) { useDraft(draft); render(); return; }
      $('#admin').innerHTML = '<div class="panel" style="max-width:640px;margin:10vh auto"><h2>Open the content files</h2>' +
        '<p class="help">The files could not be read from the server (' + esc(err.message) + '). This happens when the page is opened straight from the disk. Select <code>question-bank/question-bank.json</code>, <code>app/app.config.json</code> and the files in <code>app/content/translations/</code> and <code>app/i18n/</code> (several at once is fine). Or use <code>dist/back-office.html</code>, which has everything built in.</p>' +
        '<input type="file" id="first" accept=".json" multiple></div>';
      $('#first').onchange = function (e) {
        loadFromUploads(e.target.files).then(function (files) { absorb(files, 'your files'); render(); }, function (er) { alert(er.message); });
      };
    });
  }

  window.MPAdmin = { start: start, _test: { extract: extract, stripToSource: stripToSource, filesOut: filesOut, state: S } };
})();
