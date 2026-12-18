/*
 * Screens and controller. Reads content through MP.content, rules through the
 * engine state, and draws cards through MP.cardTypes. The only place that
 * touches the DOM and localStorage.
 */
(function (MP) {
  'use strict';
  var esc = MP.util.esc, on = MP.util.on, $ = MP.util.$;
  var E = MP.engine;

  var app = {
    content: null, L: null, lang: 'en',
    screen: 'loading', game: null, overlay: null, facetKey: null, chapterId: null,
    draft: null, timer: null, cardHandle: null, endArmed: false
  };

  /* ---------------- storage (never required to work) ---------------- */
  function storageKey() { return (app.content && app.content.config.storageKey) || 'masterparfum.v1'; }
  function load() { try { return JSON.parse(localStorage.getItem(storageKey()) || '{}'); } catch (e) { return {}; } }
  function save() {
    try {
      localStorage.setItem(storageKey(), JSON.stringify({ lang: app.lang, draft: app.draft,
        game: app.game && app.game.phase !== 'over' ? app.game : null }));
    } catch (e) { /* private mode: play without saving */ }
  }

  /* ---------------- helpers ---------------- */
  function t(k, v) { return app.L.t(k, v); }
  function c(o) { return app.L.c(o); }
  function langLabel(code) {
    var l = app.content.config.languages.filter(function (x) { return x.code === code; })[0];
    return l ? l.label : code;
  }
  function ruleById(id) { return app.content.rules.filter(function (r) { return r.id === id; })[0] || app.content.rules[0]; }
  function tableOpts() {
    var g = app.game;
    return { lang: app.lang, deluxe: g ? g.options.deluxe : app.draft.deluxe, onlyTranslated: g ? g.options.onlyTranslated : app.draft.onlyTranslated };
  }
  function tileObj(id) { return E.tileById(app.game, id); }
  function goalTarget(rules) {
    if (rules.end && rules.end.type === 'allCategoriesReach') return rules.end.target;
    return rules.scoring && rules.scoring.capPerTile;
  }
  /** A tile is closed for a player once its gauge is full (rules.scoring.capPerTile), unless every tile is. */
  function isFull(g, p, tile) {
    var cap = g.rules.scoring && g.rules.scoring.capPerTile;
    if (cap == null) return false;
    var allFull = g.tiles.every(function (x) { return (p.scores[x.id] || 0) >= cap; });
    return !allFull && (p.scores[tile.id] || 0) >= cap;
  }
  function stopTimer() { if (app.timer) { clearInterval(app.timer); app.timer = null; } }

  function setLang(code) {
    app.lang = code;
    app.L = app.content.localizer(code);
    document.documentElement.lang = code;
    save();
    render();
  }

  function dispatch(action) {
    var prev = app.game;
    app.game = E.reduce(app.game, action);
    if (app.game !== prev) soundFor(prev, app.game);
    save();
    render();
  }

  /* ---------------- sounds: one place that maps game moments to sounds ---------------- */
  function sfx(name, delay) { if (MP.sound) MP.sound.play(name, delay); }

  /** Right answers in a row by the same player, counting the last one. */
  function correctRun(g) {
    var n = 0, who = g.log.length ? g.log[g.log.length - 1].player : null;
    for (var i = g.log.length - 1; i >= 0 && g.log[i].player === who && g.log[i].outcome === 'correct'; i--) n++;
    return n;
  }

  /**
   * Sounds only where they mean something, like Duolingo: the answer (right,
   * wrong or out of time) and the end of the game. Taps stay silent.
   */
  function soundFor(prev, g) {
    if (prev.phase === g.phase) return;
    if (g.phase === 'result') {
      var out = g.current.outcome;
      if (out === 'correct') sfx(correctRun(g) >= 3 ? 'streak' : 'correct');
      else if (out === 'wrong' || out === 'timeout') sfx(out);
    } else if (g.phase === 'over') sfx(g.winners && g.winners.length ? 'win' : 'end');
  }


  /* ---------------- shell ---------------- */
  function shell(inner, opts) {
    opts = opts || {};
    var langs = app.content.config.languages.map(function (l) {
      return '<option value="' + esc(l.code) + '"' + (l.code === app.lang ? ' selected' : '') + '>' + esc(l.label) + '</option>';
    }).join('');
    var inGame = app.screen === 'game' && app.game && app.game.phase !== 'over';
    return '<header class="top">' +
      '<button class="logo" data-action="home" aria-label="' + esc(t('home')) + '"><img src="assets/logo-master-parfums.png" alt="Master Parfums"></button>' +
      '<div class="top-actions">' +
      (MP.sound ? '<button class="chip sound' + (MP.sound.enabled() ? '' : ' muted') + '" data-action="sound" aria-pressed="' + MP.sound.enabled() + '" aria-label="' +
        esc(t(MP.sound.enabled() ? 'soundOff' : 'soundOn')) + '" title="' + esc(t(MP.sound.enabled() ? 'soundOff' : 'soundOn')) + '">' +
        (MP.sound.enabled() ? '🔊' : '🔇') + '</button>' : '') +
      (inGame && app.game.rules.showScores !== false ? '<button class="chip" data-action="scores">' + esc(t('scores')) + '</button>' : '') +
      (inGame ? '<button class="chip" data-action="menu" aria-label="Menu">⋯</button>' : '') +
      '<label class="lang"><span class="sr">' + esc(t('language')) + '</span><select id="lang">' + langs + '</select></label>' +
      '</div></header><div class="stripe"></div>' +
      '<main id="screen" class="' + (opts.cls || '') + '">' + inner + '</main>' +
      (app.overlay ? '<div class="overlay" data-action="closeOverlay"></div><aside class="sheet">' + app.overlay + '</aside>' : '') +
      '<footer class="foot">' + esc(t('footer')) + (MP.content.preview ? ' · <strong>PREVIEW</strong>' : '') + '<br><img src="assets/logo-fragrantly-yours.png" alt="Fragrantly Yours"></footer>';
  }

  function bindShell(root) {
    var sel = $('#lang', root);
    if (sel) sel.addEventListener('change', function () { setLang(sel.value); });
    on(root, {
      home: function () { app.overlay = null; app.screen = 'home'; render(); },
      scores: function () { app.overlay = scoresSheet(); render(); },
      menu: function () { app.endArmed = false; app.overlay = menuSheet(); render(); },
      closeOverlay: function () { app.overlay = null; render(); },
      sound: function (a, el) {
        var v = !MP.sound.enabled();
        MP.sound.setEnabled(v);
        el.textContent = v ? '🔊' : '🔇';
        el.classList.toggle('muted', !v);
        el.setAttribute('aria-pressed', String(v));
        el.setAttribute('aria-label', t(v ? 'soundOff' : 'soundOn'));
        el.title = t(v ? 'soundOff' : 'soundOn');
      },
      endGame: function (a, el) {
        if (!app.endArmed) { app.endArmed = true; el.textContent = t('endGameConfirm'); el.classList.add('armed'); return; }
        app.endArmed = false; app.overlay = null; stopTimer(); dispatch({ type: 'END_GAME' });
      },
      howTo: function () { app.overlay = null; app.screen = 'rules'; render(); }
    });
  }

  /* ---------------- screens ---------------- */
  function homeScreen() {
    var saved = app.game && app.game.phase !== 'over' ? app.game : null;
    var cov = app.content.coverage(app.lang, true);
    return '<section class="hero">' +
      '<p class="kicker">' + esc(t('tagline')) + '</p>' +
      '<h1>' + esc(t('heroTitle')) + '</h1>' +
      '<p>' + esc(t('heroText')) + '</p>' +
      (saved ? '<button class="btn primary" data-action="resume">' + esc(t('resume')) +
        '<small>' + esc(t('resumeHint', { mode: c(saved.rules.name), n: saved.players.length, round: saved.round })) + '</small></button>' : '') +
      '<button class="btn ' + (saved ? '' : 'primary') + '" data-action="setup">' + esc(t('play')) + '</button>' +
      '<button class="btn" data-action="howTo">' + esc(t('howToPlay')) + '</button>' +
      '<button class="btn" data-action="booklet">' + esc(t('bookletTitle')) + '</button>' +
      '<button class="btn" data-action="facets">' + esc(t('facets')) + '</button>' +
      '</section>' +
      (cov.done < cov.total ? '<p class="note">' + esc(t('coverage', { done: cov.done, total: cov.total, lang: langLabel(app.lang) })) + '</p>' : '');
  }

  function setupScreen() {
    var d = app.draft;
    var rule = ruleById(d.ruleId);
    var cov = app.content.coverage(app.lang, d.deluxe);
    var players = d.players.map(function (name, i) {
      return '<div class="player-row"><input type="text" maxlength="24" data-idx="' + i + '" value="' + esc(name) + '" placeholder="' +
        esc(t('playerPlaceholder', { n: i + 1 })) + '" autocomplete="off">' +
        (d.players.length > 1 ? '<button class="icon" data-action="removePlayer" data-arg="' + i + '" aria-label="' + esc(t('removePlayer')) + '">×</button>' : '') + '</div>';
    }).join('');
    var modes = app.content.rules.map(function (r) {
      var goal = r.end.type === 'rounds' ? t('roundsHint', { n: r.end.rounds })
        : r.end.type === 'allCategoriesReach' ? t('goalHint', { n: r.end.target }) : t('freePlayHint');
      return '<button class="mode' + (r.id === rule.id ? ' selected' : '') + '" data-action="mode" data-arg="' + esc(r.id) + '">' +
        '<strong>' + esc(c(r.name)) + '</strong><span>' + esc(c(r.description)) + '</span><em>' + esc(goal) + '</em></button>';
    }).join('');
    return '<h2>' + esc(t('setupTitle')) + '</h2>' +
      '<section class="card"><p class="hint">' + esc(t('playersHint')) + '</p>' + players +
      (d.players.length < rule.players.max ? '<button class="btn ghost" data-action="addPlayer">+ ' + esc(t('addPlayer')) + '</button>' : '') +
      '</section>' +
      '<h3>' + esc(t('modeLabel')) + '</h3><div class="modes">' + modes + '</div>' +
      '<section class="card toggles">' +
      '<label class="toggle"><input type="checkbox" id="deluxe"' + (d.deluxe ? ' checked' : '') + '><span><strong>' + esc(t('deluxeLabel')) + '</strong><small>' + esc(t('deluxeHint')) + '</small></span></label>' +
      (cov.done < cov.total ? '<label class="toggle"><input type="checkbox" id="onlyTr"' + (d.onlyTranslated ? ' checked' : '') + '><span><strong>' +
        esc(t('onlyTranslatedLabel', { lang: langLabel(app.lang) })) + '</strong><small>' + esc(t('onlyTranslatedHint')) + ' ' +
        esc(t('coverage', { done: cov.done, total: cov.total, lang: langLabel(app.lang) })) + '</small></span></label>' : '') +
      '</section>' +
      '<p class="error" id="setupError" role="alert"></p>' +
      '<button class="btn primary" data-action="start">' + esc(t('startGame')) + '</button>';
  }

  function bindSetup(root) {
    var d = app.draft;
    root.querySelectorAll('.player-row input').forEach(function (inp) {
      inp.addEventListener('input', function () { d.players[Number(inp.getAttribute('data-idx'))] = inp.value; save(); });
      inp.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); d.players.push(''); render(); var last = document.querySelectorAll('.player-row input'); last[last.length - 1].focus(); }
      });
    });
    var dl = $('#deluxe', root); if (dl) dl.addEventListener('change', function () { d.deluxe = dl.checked; save(); render(); });
    var ot = $('#onlyTr', root); if (ot) ot.addEventListener('change', function () { d.onlyTranslated = ot.checked; save(); });
    on(root, {
      addPlayer: function () { d.players.push(''); render(); var l = document.querySelectorAll('.player-row input'); l[l.length - 1].focus(); },
      removePlayer: function (i) { d.players.splice(Number(i), 1); render(); },
      mode: function (id) { d.ruleId = id; save(); render(); },
      start: startGame
    });
  }

  function startGame() {
    var d = app.draft;
    var rule = ruleById(d.ruleId);
    var names = d.players.map(function (s) { return s.trim(); }).filter(Boolean);
    var errEl = $('#setupError');
    if (names.length < rule.players.min) { errEl.textContent = t('needPlayers', { n: rule.players.min }); return; }
    if (names.length > rule.players.max) { errEl.textContent = t('tooManyPlayers', { n: rule.players.max }); return; }
    if (!names.length) names = [t('playerPlaceholder', { n: 1 })];
    var opts = { lang: app.lang, deluxe: d.deluxe, onlyTranslated: !!d.onlyTranslated && app.content.coverage(app.lang, d.deluxe).done < app.content.coverage(app.lang, d.deluxe).total };
    var tiles = app.content.tiles(opts);
    if (!tiles.length) { errEl.textContent = t('noCards'); return; }
    if (rule.players.shuffleOrder) names = E.shuffle(names);
    app.game = E.createGame({ rules: rule, players: names, tiles: tiles, levelPoints: app.content.levelPoints(), options: opts, now: Date.now() });
    app.screen = 'game';
    save();
    render();
  }

  function rulesScreen() {
    return '<h2>' + esc(t('rulesTitle')) + '</h2><section class="card prose">' +
      ['rules1', 'rules2', 'rules3', 'rules4'].map(function (k) { return '<p>' + esc(t(k)) + '</p>'; }).join('') +
      '</section><h3>' + esc(t('modeLabel')) + '</h3>' +
      app.content.rules.map(function (r) { return '<section class="card"><strong>' + esc(c(r.name)) + '</strong><p>' + esc(c(r.description)) + '</p></section>'; }).join('') +
      '<button class="btn" data-action="home">' + esc(t('back')) + '</button>';
  }

  /* ---------------- booklet: the 12 facets and the first chapters ----------------
   * These screens have their own address (#/facets/citrus, #/booklet/smell), so the
   * phone's Back button works and a page can be shared or bookmarked.
   */
  var BOOK_SCREENS = { facets: 1, facet: 1, booklet: 1, chapter: 1 };

  function sortedFacetKeys() {
    var f = app.content.bank.facets;
    return Object.keys(f).sort(function (a, b) { return f[a].pen - f[b].pen; });
  }
  function chapters() { return ((app.content.bank.booklet || {}).chapters) || []; }
  function chapterById(id) { return chapters().filter(function (ch) { return ch.id === id; })[0]; }
  function facetColor(k) { return (app.content.config.facetColors || {})[k] || '#999'; }
  function media(path) { return app.content.mediaUrl(path); }
  function crumb(href, label) { return '<a class="crumb" href="' + href + '">‹ ' + esc(label) + '</a>'; }

  function facetsScreen() {
    var f = app.content.bank.facets;
    return crumb('#/booklet', t('bookletTitle')) +
      '<h2>' + esc(t('facetsTitle')) + '</h2><p>' + esc(t('facetsText')) + ' ' + esc(t('facetsTap')) + '</p><div class="facets">' +
      sortedFacetKeys().map(function (k) {
        return '<a class="facet" href="#/facets/' + esc(k) + '" style="--c:' + esc(facetColor(k)) + '">' +
          (f[k].image ? '<img class="facet-thumb" src="' + esc(media(f[k].image)) + '" alt="" loading="lazy">' : '') +
          '<span class="facet-label"><span class="pen-dot">' + f[k].pen + '</span><span class="facet-name">' + esc(c(f[k].name)) + '</span></span></a>';
      }).join('') + '</div>' +
      '<a class="btn" href="#/booklet/pyramid">' + esc(t('seePyramid')) + '</a>' +
      '<button class="btn ghost" data-action="home">' + esc(t('home')) + '</button>';
  }

  function section(label, text) {
    return text ? '<section class="f-sec"><h3>' + esc(label) + '</h3>' + MP.booklet.render(text) + '</section>' : '';
  }

  /** One facet = one page of the booklet (p.24 to 35). */
  function facetScreen() {
    var key = app.facetKey, f = app.content.bank.facets[key], keys = sortedFacetKeys(), i = keys.indexOf(key);
    var prev = keys[(i + keys.length - 1) % keys.length], next = keys[(i + 1) % keys.length];
    var nav = function (k, cls) {
      var o = app.content.bank.facets[k];
      return '<a class="btn ghost ' + cls + '" href="#/facets/' + esc(k) + '">' + (cls === 'prev' ? '‹ ' : '') +
        '<span class="pen-dot" style="--c:' + esc(facetColor(k)) + '">' + o.pen + '</span> ' + esc(c(o.name)) + (cls === 'next' ? ' ›' : '') + '</a>';
    };
    var level = f.pyramid ? { top: 'noteTop', heart: 'noteHeart', base: 'noteBase' }[f.pyramid] : null;
    return '<article class="facet-page" style="--c:' + esc(facetColor(key)) + '">' + crumb('#/facets', t('facetsTitle')) +
      '<p class="kicker">' + esc(t('penLabel', { n: f.pen })) + (f.bookletPage ? ' · ' + esc(t('bookletPage', { n: f.bookletPage })) : '') + '</p>' +
      '<h1 class="facet-title"><span class="pen-dot big">' + f.pen + '</span>' + esc(c(f.title) || t('facetLabel', { name: c(f.name) })) + '</h1>' +
      (f.lead ? '<p class="lead">' + MP.booklet.inline(c(f.lead)) + '</p>' : '') +
      (f.image ? '<figure class="f-photo"><img src="' + esc(media(f.image)) + '" alt="' + esc(c(f.name)) + '"></figure>' : '') +
      (level ? '<a class="chip level" href="#/booklet/pyramid">' + MP.booklet.pyramidIcon(f.pyramid) + ' ' + esc(t(level)) + '</a>' : '') +
      (f.intro ? MP.booklet.render(c(f.intro)) : '') +
      section(t('ingredients'), c(f.ingredients)) +
      section(t('usage'), c(f.usage)) +
      (f.words ? '<section class="f-sec words"><h3>' + esc(t('wordsForIt')) + '</h3><p>' + MP.booklet.inline(c(f.words)) + '</p></section>' : '') +
      (f.footnote ? '<p class="footnote">* ' + MP.booklet.inline(c(f.footnote)) + '</p>' : '') +
      (!f.lead && !f.usage ? '<p class="hint">' + esc(t('facetNoText')) + '</p>' : '') +
      '</article><div class="pager">' + nav(prev, 'prev') + nav(next, 'next') + '</div>' +
      '<a class="btn" href="#/facets">' + esc(t('facetsTitle')) + '</a>';
  }

  function bookletScreen() {
    return '<h2>' + esc(t('bookletTitle')) + '</h2><p>' + esc(t('bookletText')) + '</p>' +
      '<ol class="toc">' + chapters().map(function (ch) {
        return '<li><a href="#/booklet/' + esc(ch.id) + '"><span>' + esc(c(ch.title)) + '</span><small>' + esc(t('bookletPage', { n: ch.pages })) + '</small></a></li>';
      }).join('') +
      '<li class="toc-facets"><a href="#/facets"><span>' + esc(t('facetsTitle')) + '</span><small>' + esc(t('bookletPage', { n: '24–35' })) + '</small></a></li></ol>' +
      '<button class="btn ghost" data-action="home">' + esc(t('home')) + '</button>';
  }

  /** The 12 facets stacked as a pyramid, grouped by top, heart and base note. Each band opens its facet. */
  function pyramidWidget() {
    var f = app.content.bank.facets, keys = sortedFacetKeys(), n = keys.length;
    var groups = [['top', 'noteTop'], ['heart', 'noteHeart'], ['base', 'noteBase']];
    return '<div class="pyramid">' + groups.map(function (g) {
      var ks = keys.filter(function (k) { return f[k].pyramid === g[0]; });
      if (!ks.length) return '';
      return '<section class="pyr-group pyr-' + g[0] + '"><h4>' + MP.booklet.pyramidIcon(g[0]) + ' ' + esc(t(g[1])) + '</h4>' +
        ks.map(function (k) {
          var w = 52 + 48 * keys.indexOf(k) / (n - 1);
          return '<a class="pyr-band" href="#/facets/' + esc(k) + '" style="--c:' + esc(facetColor(k)) + ';width:' + w.toFixed(1) + '%">' +
            '<span class="pen-dot">' + f[k].pen + '</span><span class="pyr-name">' + esc(c(f[k].name)) + '</span>' +
            (f[k].image ? '<img src="' + esc(media(f[k].image)) + '" alt="" loading="lazy">' : '') + '</a>';
        }).join('') + '</section>';
    }).join('') + '</div>';
  }

  /** The CRÉEZ UN PARFUM table of the booklet (p.22-23), built from the "Créez un parfum" cards. */
  function perfumeTableWidget() {
    var b = app.content.bank, keys = sortedFacetKeys(), f = b.facets;
    var cards = Object.keys(b.items).map(function (k) { return b.items[k]; })
      .filter(function (it) { return it.type === 'create_perfume' && it.tablePens; })
      .sort(function (x, y) { return (x.tableRow || 99) - (y.tableRow || 99); });
    var head = '<tr><th></th>' + keys.map(function (k) {
      return '<th style="--c:' + esc(facetColor(k)) + '"><a href="#/facets/' + esc(k) + '"><small>' + esc(c(f[k].name)) + '</small><span class="pen-dot">' + f[k].pen + '</span></a></th>';
    }).join('') + '</tr>';
    var body = Object.keys(b.perfumeFamilies).map(function (fam) {
      var F = b.perfumeFamilies[fam], rows = cards.filter(function (it) { return it.family === fam; });
      if (!rows.length) return '';
      return '<tr class="fam"><th colspan="' + (keys.length + 1) + '">' + esc(c(F.name)) + '</th></tr>' + rows.map(function (it) {
        var on = {}; it.tablePens.forEach(function (n) { on[n] = true; });
        return '<tr tabindex="0"><th>' + esc(c(it.subFamily) || c(it.targetLabel)) + '</th>' + keys.map(function (k) {
          var n = f[k].pen;
          return '<td style="--c:' + esc(facetColor(k)) + '">' + (n === F.dominantPen ? '<b class="dom">★</b>' : on[n] ? '<i class="dot"></i>' : '') + '</td>';
        }).join('') + '</tr>';
      }).join('');
    }).join('');
    return '<div class="cp-table"><table><colgroup><col class="name">' + keys.map(function () { return '<col>'; }).join('') + '</colgroup><thead>' + head + '</thead><tbody>' + body + '</tbody></table></div>';
  }

  function chapterScreen() {
    var list = chapters(), ch = chapterById(app.chapterId), i = list.indexOf(ch);
    var imgs = ch.images || {};
    var image = function (k) { var im = imgs[k]; return im ? { src: media(im.src), alt: c(im.alt) } : null; };
    var prev = list[i - 1], next = list[i + 1];
    return '<article class="chapter">' + crumb('#/booklet', t('bookletTitle')) +
      '<p class="kicker">' + esc(t('bookletPage', { n: ch.pages })) + '</p><h1>' + esc(c(ch.title)) + '</h1>' +
      MP.booklet.render(c(ch.text), image, { pyramid: pyramidWidget, 'perfume-table': perfumeTableWidget }) + '</article>' +
      '<div class="pager">' + (prev ? '<a class="btn ghost prev" href="#/booklet/' + esc(prev.id) + '">‹ ' + esc(c(prev.title)) + '</a>' : '<span></span>') +
      (next ? '<a class="btn ghost next" href="#/booklet/' + esc(next.id) + '">' + esc(c(next.title)) + ' ›</a>'
        : '<a class="btn ghost next" href="#/facets">' + esc(t('facetsTitle')) + ' ›</a>') + '</div>' +
      '<a class="btn" href="#/booklet">' + esc(t('bookletTitle')) + '</a>';
  }

  /** Reads the address (#/facets/citrus…) and shows the matching booklet screen. */
  function route() {
    var m = /^#\/(facets|booklet)(?:\/([\w-]+))?$/.exec(location.hash || '');
    if (!m) {
      if (BOOK_SCREENS[app.screen]) { app.screen = 'home'; render(); }
      return;
    }
    if (m[1] === 'facets') {
      if (m[2] && app.content.bank.facets[m[2]]) { app.screen = 'facet'; app.facetKey = m[2]; }
      else app.screen = 'facets';
    } else if (m[2] && chapterById(m[2])) { app.screen = 'chapter'; app.chapterId = m[2]; }
    else app.screen = 'booklet';
    app.overlay = null;
    render();
  }
  /** Leaving the booklet: drop its address so a reload does not reopen it. */
  function clearBookletHash() {
    if (/^#\/(facets|booklet)/.test(location.hash) && history.replaceState) history.replaceState(null, '', location.pathname + location.search);
  }

  /* ---------------- game ---------------- */
  function roundLine(g) {
    var end = g.rules.end || {};
    return end.type === 'rounds' ? t('roundOf', { n: g.round, total: end.rounds }) : t('round', { n: g.round });
  }

  function gameScreen() {
    var g = app.game, p = E.currentPlayer(g);
    switch (g.phase) {
      case 'handoff':
        return '<section class="handoff">' +
          '<p class="kicker">' + esc(roundLine(g)) + '</p>' +
          '<p>' + esc(t('handoffTitle')) + '</p><h1>' + esc(p.name) + '</h1>' +
          '<button class="btn primary big" data-action="ready">' + esc(t('handoffReady', { name: p.name })) + '</button></section>';

      case 'chooseTile': {
        var target = goalTarget(g.rules);
        var tiles = g.tiles.map(function (tile) {
          var score = p.scores[tile.id] || 0;
          var color = app.content.tileColor(tile);
          var bar = g.rules.showScores === false ? '' :
            (target && tile.countsForGoal
              ? '<span class="gauge"><i style="width:' + Math.min(100, score / target * 100) + '%;background:' + esc(color) + '"></i></span><small>' + score + '/' + target + (score >= target ? ' ✓' : '') + '</small>'
              : '<small>' + score + ' pts</small>');
          var full = isFull(g, p, tile);
          return '<button class="tile' + (full ? ' full' : '') + '" style="--c:' + esc(color) + '" data-action="tile" data-arg="' + esc(tile.id) + '"' + (full ? ' disabled' : '') + '>' +
            '<strong>' + esc(app.content.tileLabel(tile, app.L)) + '</strong>' + bar + '</button>';
        }).join('');
        return '<p class="kicker">' + esc(c(g.rules.name)) + ' · ' + esc(roundLine(g)) + '</p>' +
          (g.bonus ? '<p class="banner">' + esc(t('bonusTurn')) + '</p>' : '') +
          '<h2>' + esc(t('yourTurn', { name: p.name })) + '</h2><p>' + esc(t('chooseCategory')) + '</p>' +
          '<div class="tiles">' + tiles + '</div>';
      }

      case 'chooseLevel': {
        var tile = tileObj(g.current.tileId);
        var opts = tableOpts();
        var levels = app.content.levels.map(function (lv) {
          var n = app.content.candidates(tile, lv.key, opts).length;
          return '<button class="level" data-action="level" data-arg="' + esc(lv.key) + '"' + (n ? '' : ' disabled') + '>' +
            '<span class="mood">' + esc(t('mood_' + lv.key)) + '</span><strong>' + esc(c(lv.name)) + '</strong>' +
            '<em>' + (n ? esc(t('levelPoints', { n: g.levelPoints[lv.key] })) : esc(t('noCardHere'))) + '</em></button>';
        }).join('');
        return '<p class="kicker" style="color:' + esc(app.content.tileColor(tile)) + '">' + esc(app.content.tileLabel(tile, app.L)) + '</p>' +
          '<h2>' + esc(t('chooseLevel')) + '</h2><div class="levels">' + levels + '</div>' +
          '<button class="btn ghost" data-action="back">' + esc(t('back')) + '</button>';
      }

      case 'draw':
        if (app.content.candidates(tileObj(g.current.tileId), g.current.level, tableOpts()).length) return '';
        return '<p class="note">' + esc(t('noCards')) + '</p><button class="btn" data-action="endTurnNoCard">' + esc(t('continue')) + '</button>';

      case 'question': {
        var tq = tileObj(g.current.tileId);
        var pts = g.current.level ? g.levelPoints[g.current.level] : ((g.rules.scoring.cardTypePoints || {})[g.current.itemType] || 1);
        var lvl = g.current.level ? ' · ' + c(app.content.bank.levels[g.current.level].name) : '';
        return '<article class="qcard" style="--c:' + esc(app.content.tileColor(tq)) + '">' +
          '<header><span>' + esc(app.content.tileLabel(tq, app.L) + lvl) + '</span><span class="pts">+' + pts + '</span></header>' +
          '<div class="timer" hidden><i></i><span></span></div>' +
          '<div class="card-body" id="cardBody"></div>' +
          '<button class="link" data-action="skip">' + esc(t('skip')) + '</button></article>';
      }

      case 'result': {
        var cur = g.current, item = app.content.bank.items[cur.itemId], ct = MP.cardTypes.get(item.type);
        var title = { correct: 'correctTitle', wrong: 'wrongTitle', timeout: 'timeoutTitle', skipped: 'skippedTitle' }[cur.outcome];
        var tr = tileObj(cur.tileId);
        var ptsLine = cur.outcome === 'correct' && g.rules.showScores !== false
          ? (cur.points > 0 ? (cur.points === 1 ? t('pointWon') : t('pointsWon', { n: cur.points })) : t('gaugeFull')) : '';
        return '<article class="qcard result is-' + esc(cur.outcome) + '" style="--c:' + esc(app.content.tileColor(tr)) + '">' +
          '<h2>' + esc(t(title)) + '</h2>' + (ptsLine ? '<p class="points">' + esc(ptsLine) + '</p>' : '') +
          ct.renderResult({ item: item, L: app.L, content: app.content, current: cur }) +
          '</article><button class="btn primary" data-action="next">' + esc(t('continue')) + '</button>';
      }

      case 'over': return overScreen();
    }
    return '';
  }

  function bindGame(root) {
    var g = app.game;
    on(root, {
      ready: function () { dispatch({ type: 'READY' }); },
      tile: function (id) { dispatch({ type: 'CHOOSE_TILE', tileId: id }); },
      level: function (lv) { dispatch({ type: 'CHOOSE_LEVEL', level: lv }); },
      back: function () { dispatch({ type: 'BACK' }); },
      skip: function () { stopTimer(); dispatch({ type: 'RESOLVE', outcome: 'skipped' }); },
      next: function () { dispatch({ type: 'NEXT' }); },
      playAgain: function () {
        var names = g.players.map(function (p) { return p.name; });
        app.draft.players = names; app.draft.ruleId = g.rules.id;
        var rule = ruleById(g.rules.id);
        if (rule.players.shuffleOrder) names = E.shuffle(names);
        app.game = E.createGame({ rules: rule, players: names, tiles: app.content.tiles(g.options), levelPoints: app.content.levelPoints(), options: g.options, now: Date.now() });
        save(); render();
      },
      newGame: function () { app.draft.players = g.players.map(function (p) { return p.name; }); app.screen = 'setup'; render(); },
      endTurnNoCard: function () { dispatch({ type: 'BACK' }); }
    });

    // Automatic steps: random choices and drawing a card.
    var t2 = g.rules.turn || {};
    if (g.phase === 'chooseTile' && t2.category === 'random') {
      var pl = E.currentPlayer(g);
      var tile = E.randomOf(g.tiles.filter(function (x) { return !isFull(g, pl, x); })); return setTimeout(function () { dispatch({ type: 'CHOOSE_TILE', tileId: tile.id }); }, 0);
    }
    if (g.phase === 'chooseLevel' && t2.level === 'random') {
      var tl = tileObj(g.current.tileId), opts = tableOpts();
      var ok = app.content.levels.filter(function (lv) { return app.content.candidates(tl, lv.key, opts).length; });
      if (ok.length) return setTimeout(function () { dispatch({ type: 'CHOOSE_LEVEL', level: E.randomOf(ok).key }); }, 0);
    }
    if (g.phase === 'draw') {
      var td = tileObj(g.current.tileId);
      var pick = E.pickItem(g, app.content.candidates(td, g.current.level, tableOpts()));
      if (pick) return setTimeout(function () { dispatch({ type: 'DRAW', itemId: pick.itemId, itemType: pick.itemType, reshuffled: pick.reshuffled }); }, 0);
    }
    if (g.phase === 'question') mountCard(root);
  }

  function mountCard(root) {
    var g = app.game, item = app.content.bank.items[g.current.itemId];
    var ct = MP.cardTypes.get(item.type);
    var resolved = false;
    var ctx = {
      item: item, L: app.L, content: app.content, state: g, el: $('#cardBody', root),
      stopTimer: stopTimer,
      resolve: function (outcome, answer) {
        if (resolved) return; resolved = true; stopTimer();
        dispatch({ type: 'RESOLVE', outcome: outcome, answer: answer });
      }
    };
    app.cardHandle = ct.render(ctx) || {};
    var secs = E.timerFor(g);
    if (secs) {
      var box = $('.timer', root), bar = box.querySelector('i'), label = box.querySelector('span');
      box.hidden = false;
      var end = Date.now() + secs * 1000;
      var tick = function () {
        var left = Math.max(0, end - Date.now());
        bar.style.width = (left / (secs * 1000) * 100) + '%';
        label.textContent = Math.ceil(left / 1000) + ' s';
        box.classList.toggle('low', left < 5000);
        if (left <= 0) {
          stopTimer(); label.textContent = t('timeUp');
          if (app.cardHandle.onTimeout) app.cardHandle.onTimeout(); else ctx.resolve('timeout', null);
        }
      };
      tick();
      app.timer = setInterval(tick, 200);
    }
  }

  function standingsTable(g) {
    var target = goalTarget(g.rules);
    var best = {};
    g.tiles.forEach(function (tile) { best[tile.id] = Math.max.apply(null, g.players.map(function (p) { return p.scores[tile.id] || 0; })); });
    return '<ol class="standings">' + E.standings(g).map(function (p) {
      var gauges = g.tiles.map(function (tile) {
        var s = p.scores[tile.id] || 0, col = app.content.tileColor(tile);
        var scale = target && tile.countsForGoal ? target : best[tile.id];
        var pct = scale ? Math.min(100, s / scale * 100) : 0;
        return '<span class="mini" title="' + esc(app.content.tileLabel(tile, app.L)) + ': ' + s + '" style="--c:' + esc(col) + '">' +
          '<i style="width:' + pct + '%"></i></span>';
      }).join('');
      return '<li' + (g.winners && g.winners.indexOf(p.id) >= 0 ? ' class="winner"' : '') + '><span class="name">' + esc(p.name) + '</span>' +
        '<span class="total">' + p.total + '</span><span class="gauges">' + gauges + '</span>' +
        '<small>' + esc(t('rightAnswers', { n: p.correct })) + ' / ' + p.answered + '</small></li>';
    }).join('') + '</ol>';
  }

  function scoresSheet() {
    var g = app.game;
    return '<h2>' + esc(t('scores')) + '</h2><p class="kicker">' + esc(c(g.rules.name)) + ' · ' + esc(roundLine(g)) + '</p>' +
      standingsTable(g) + '<button class="btn" data-action="closeOverlay">' + esc(t('continue')) + '</button>';
  }

  function menuSheet() {
    return '<button class="btn" data-action="howTo">' + esc(t('howToPlay')) + '</button>' +
      '<button class="btn ko" data-action="endGame">' + esc(t('endGame')) + '</button>' +
      '<button class="btn ghost" data-action="closeOverlay">' + esc(t('back')) + '</button>';
  }

  function overScreen() {
    var g = app.game;
    var names = g.players.filter(function (p) { return (g.winners || []).indexOf(p.id) >= 0; }).map(function (p) { return p.name; });
    var title = names.length === 1 ? t('winnerOne', { name: names[0] }) : names.length > 1 ? t('winnerMany', { names: names.join(', ') }) : t('noWinner');
    var colors = ['#d65c92', '#499ec8', '#e5b83e', '#86ad57'];
    var confetti = names.length ? '<div class="confetti" aria-hidden="true">' + Array.apply(null, Array(36)).map(function (x, i) {
      return '<i style="left:' + Math.round(Math.random() * 100) + '%;background:' + colors[i % 4] + ';animation-delay:' + (Math.random() * 0.8).toFixed(2) +
        's;animation-duration:' + (2.2 + Math.random() * 1.6).toFixed(2) + 's"></i>';
    }).join('') + '</div>' : '';
    return confetti + '<section class="over"><p class="kicker">' + esc(t('gameOverTitle')) + '</p><h1>' + esc(title) + '</h1></section>' +
      (g.rules.showScores !== false ? standingsTable(g) : '') +
      '<button class="btn primary" data-action="playAgain">' + esc(t('playAgain')) + '</button>' +
      '<button class="btn" data-action="newGame">' + esc(t('newGame')) + '</button>';
  }

  /* ---------------- render ---------------- */
  function render() {
    stopTimer();
    var root = document.getElementById('app');
    if (app.screen === 'loading' || app.screen === 'error') return;
    if (app.screen === 'game' && !app.game) app.screen = 'home';
    if (!BOOK_SCREENS[app.screen]) clearBookletHash();
    var inner = { home: homeScreen, setup: setupScreen, rules: rulesScreen, facets: facetsScreen, facet: facetScreen,
      booklet: bookletScreen, chapter: chapterScreen, game: gameScreen }[app.screen]();
    root.innerHTML = shell(inner, { cls: 'screen-' + app.screen + (app.game ? ' phase-' + app.game.phase : '') });
    window.scrollTo(0, 0);
    bindShell(root);
    var main = $('#screen', root);
    on(main, {
      resume: function () { app.screen = 'game'; render(); },
      setup: function () { app.screen = 'setup'; render(); },
      facets: function () { location.hash = '#/facets'; },
      booklet: function () { location.hash = '#/booklet'; }
    });
    if (app.screen === 'chapter') main.querySelectorAll('.cp-table tbody tr[tabindex]').forEach(function (tr) {
      tr.addEventListener('click', function () { tr.classList.toggle('hl'); });
    });
    if (app.screen === 'setup') bindSetup(main);
    if (app.screen === 'game') bindGame(main);
  }

  function pickStartLanguage(saved) {
    var codes = app.content.config.languages.map(function (l) { return l.code; });
    var params = new URLSearchParams(location.search);
    var wanted = [params.get('lang'), saved.lang].concat((navigator.languages || [navigator.language || '']).map(function (l) { return (l || '').slice(0, 2).toLowerCase(); }));
    for (var i = 0; i < wanted.length; i++) if (wanted[i] && codes.indexOf(wanted[i]) >= 0) return wanted[i];
    return app.content.config.uiFallbackLanguage || codes[0];
  }

  function start(configPath) {
    var root = document.getElementById('app');
    MP.content.load(configPath).then(function (content) {
      app.content = content;
      var saved = load();
      app.draft = saved.draft || { players: ['', ''], ruleId: content.rules[0].id, deluxe: false, onlyTranslated: false };
      app.game = saved.game && saved.game.v === 1 ? saved.game : null;
      app.lang = pickStartLanguage(saved);
      app.L = content.localizer(app.lang);
      document.documentElement.lang = app.lang;
      app.screen = 'home';
      window.addEventListener('hashchange', route);
      if (/^#\/(facets|booklet)/.test(location.hash)) route(); else render();
    }).catch(function (e) {
      console.error(e);
      app.screen = 'error';
      root.innerHTML = '<main id="screen"><section class="card"><h2>Master Parfums</h2><p>' + esc(e.message) +
        '</p><p>The game content could not be loaded. If you opened the file directly, use the single-file version or serve the folder over http.</p></section></main>';
    });
  }

  MP.app = { start: start, _state: app };
})(window.MP = window.MP || {});
