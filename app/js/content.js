/*
 * Content layer: loads the app config, the question bank, the per-language
 * translation overlays, the UI strings and the rule sets. Knows nothing about
 * screens or game flow.
 *
 * Every file is fetched by the path written in app.config.json. When the app
 * runs as the single-file build, the same paths are read from
 * window.MP_BUNDLE instead, so nothing else changes.
 */
(function (MP) {
  'use strict';

  /*
   * Preview mode (?preview=1): the back-office stores its unsaved draft in
   * localStorage under "masterparfum.preview" ({ files: { path: json } }).
   * Those files win over the real ones, so an editor can test changes in the
   * game before exporting them.
   */
  var PREVIEW = (function () {
    if (!/[?&]preview=1\b/.test(location.search)) return null;
    try { return JSON.parse(localStorage.getItem('masterparfum.preview') || 'null'); } catch (e) { return null; }
  })();

  function getJSON(path) {
    if (PREVIEW && PREVIEW.files && PREVIEW.files[path] !== undefined) {
      return Promise.resolve(JSON.parse(JSON.stringify(PREVIEW.files[path])));
    }
    if (window.MP_BUNDLE && window.MP_BUNDLE.files) {
      var f = window.MP_BUNDLE.files[path];
      if (f === undefined) return Promise.reject(new Error('Not in bundle: ' + path));
      return Promise.resolve(JSON.parse(JSON.stringify(f)));
    }
    return fetch(path, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error(path + ': HTTP ' + r.status);
      return r.json();
    });
  }

  function optionalJSON(path) {
    return getJSON(path).catch(function (e) { console.warn('[MP] skipped', path, e.message); return null; });
  }

  function isLocalized(v) {
    // A LocalizedText is a plain object whose values are strings or null.
    if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
    var keys = Object.keys(v);
    return keys.length > 0 && keys.every(function (k) { return /^[a-z]{2,3}(-[A-Za-z0-9]+)?$/.test(k) && (v[k] === null || typeof v[k] === 'string'); });
  }

  /**
   * Merge a translation overlay into the bank. The overlay mirrors the bank's
   * shape but holds plain strings; each string lands in the matching
   * LocalizedText under `lang`. Arrays of { id, text } (quiz choices) take an
   * object keyed by id: "choices": { "a": "…", "b": "…" }.
   */
  function mergeOverlay(target, overlay, lang) {
    Object.keys(overlay).forEach(function (k) {
      if (k.charAt(0) === '_') return; // _meta and comments
      var ov = overlay[k];
      var tv = target[k];
      if (typeof ov === 'string') {
        if (tv == null || isLocalized(tv)) {
          target[k] = Object.assign({}, tv || {});
          target[k][lang] = ov;
        }
      } else if (Array.isArray(tv) && ov && typeof ov === 'object') {
        Object.keys(ov).forEach(function (id) {
          var el = tv.filter(function (e) { return e && e.id === id; })[0];
          if (!el) return;
          if (typeof ov[id] === 'string') mergeOverlay(el, { text: ov[id] }, lang);
          else mergeOverlay(el, ov[id], lang);
        });
      } else if (ov && typeof ov === 'object' && tv && typeof tv === 'object') {
        mergeOverlay(tv, ov, lang);
      }
    });
  }

  /** Localizer for one language. */
  function makeLocalizer(lang, ui, uiFallback, contentOrder) {
    var order = [lang].concat(contentOrder.filter(function (l) { return l !== lang; }));
    function pick(obj) {
      if (obj == null) return { text: '', lang: null };
      if (typeof obj === 'string') return { text: obj, lang: null };
      for (var i = 0; i < order.length; i++) {
        if (obj[order[i]]) return { text: obj[order[i]], lang: order[i] };
      }
      var any = Object.keys(obj).filter(function (k) { return obj[k]; })[0];
      return any ? { text: obj[any], lang: any } : { text: '', lang: null };
    }
    return {
      lang: lang,
      /** UI string with {placeholders}. */
      t: function (key, vars) {
        var s = (ui && ui[key]) || (uiFallback && uiFallback[key]) || key;
        if (vars) s = s.replace(/\{(\w+)\}/g, function (m, v) { return vars[v] != null ? vars[v] : m; });
        return s;
      },
      /** Content text in the best available language. */
      c: function (obj) { return pick(obj).text; },
      /** Content text plus the language it came from. */
      cl: pick,
      /** True when obj has text in exactly this language. */
      has: function (obj) { return !!(obj && obj[lang]); }
    };
  }

  /**
   * Load everything. Returns a Promise of the content model.
   */
  function load(configPath) {
    return getJSON(configPath).then(function (config) {
      var c = config.content;
      var langs = config.languages;
      var jobs = [
        getJSON(c.bank),
        Promise.all(Object.keys(c.translations || {}).map(function (lang) {
          return optionalJSON(c.translations[lang]).then(function (o) { return { lang: lang, data: o }; });
        })),
        Promise.all(langs.map(function (l) {
          return optionalJSON(l.ui).then(function (o) { return { lang: l.code, data: o || {} }; });
        })),
        Promise.all(config.rules.map(optionalJSON))
      ];
      return Promise.all(jobs).then(function (r) {
        var bank = r[0];
        r[1].forEach(function (o) {
          if (!o.data) return;
          mergeOverlay(bank, o.data, o.lang);
          if (bank.languages.indexOf(o.lang) < 0) bank.languages.push(o.lang);
        });
        var ui = {};
        r[2].forEach(function (o) { ui[o.lang] = o.data; });
        var rules = r[3].filter(Boolean).sort(function (a, b) { return (a.order || 99) - (b.order || 99); });
        return new Content(config, bank, ui, rules);
      });
    });
  }

  function sortedEntries(obj) {
    return Object.keys(obj).map(function (k) { return Object.assign({ key: k }, obj[k]); })
      .sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
  }

  function Content(config, bank, ui, rules) {
    this.config = config;
    this.bank = bank;
    this.ui = ui;
    this.rules = rules;
    this.items = Object.keys(bank.items).map(function (k) { return bank.items[k]; });
    this.levels = sortedEntries(bank.levels);
    this.categories = sortedEntries(bank.categories);
  }

  Content.prototype.localizer = function (lang) {
    var cfg = this.config;
    var contentOrder = [].concat(cfg.content.fallbackLanguages || [], [this.bank.sourceLanguage]);
    return makeLocalizer(lang, this.ui[lang], this.ui[cfg.uiFallbackLanguage], contentOrder);
  };

  Content.prototype.levelPoints = function () {
    var out = {};
    this.levels.forEach(function (l) { out[l.key] = l.points; });
    return out;
  };

  Content.prototype.mediaUrl = function (path) {
    if (!path) return null;
    if (/^(data:|https?:)/.test(path)) return path; // image stored inline by the back-office
    var full = this.config.content.mediaBase + path;
    if (window.MP_BUNDLE && window.MP_BUNDLE.media && window.MP_BUNDLE.media[full]) return window.MP_BUNDLE.media[full];
    return full;
  };

  /** Card types enabled for a table (pocket only, or pocket + deluxe). */
  Content.prototype.enabledCardTypes = function (deluxe) {
    var d = this.config.decks;
    return d.pocket.cardTypes.concat(deluxe ? d.deluxe.cardTypes : []);
  };

  /**
   * Board tiles: one per quiz category, plus one per extra card type that is
   * enabled and has playable cards.
   */
  Content.prototype.tiles = function (opts) {
    var self = this;
    var types = this.enabledCardTypes(opts.deluxe);
    var tiles = [];
    if (types.indexOf('quiz') >= 0) {
      this.categories.forEach(function (cat) {
        tiles.push({ id: 'cat:' + cat.key, kind: 'category', category: cat.key, cardType: 'quiz',
          needsLevel: true, countsForGoal: true });
      });
    }
    types.filter(function (t) { return t !== 'quiz'; }).forEach(function (type) {
      tiles.push({ id: 'type:' + type, kind: 'cardType', cardType: type, needsLevel: false, countsForGoal: false });
    });
    return tiles.filter(function (t) { return self.candidates(t, null, opts).length > 0; });
  };

  Content.prototype.tileLabel = function (tile, L) {
    if (tile.kind === 'category') return L.c(this.bank.categories[tile.category].name);
    return L.c((this.bank.cardTypes[tile.cardType] || {}).name) || tile.cardType;
  };

  Content.prototype.tileColor = function (tile) {
    if (tile.kind === 'category') return this.bank.categories[tile.category].color;
    return ((this.config.cardTypeTiles || {})[tile.cardType] || {}).color || '#555';
  };

  /**
   * Playable cards for a tile (and level, for quiz tiles).
   * opts.lang + opts.onlyTranslated hide cards not translated into the language.
   */
  Content.prototype.candidates = function (tile, level, opts) {
    var reg = MP.cardTypes;
    return this.items.filter(function (it) {
      if (it.type !== tile.cardType) return false;
      if (tile.kind === 'category' && it.category !== tile.category) return false;
      if (level && it.level !== level) return false;
      var ct = reg.get(it.type);
      if (!ct || !ct.isPlayable(it)) return false;
      if (opts.onlyTranslated && !ct.isTranslated(it, opts.lang)) return false;
      return true;
    });
  };

  /** How much of the playable content is translated into a language. */
  Content.prototype.coverage = function (lang, deluxe) {
    var reg = MP.cardTypes;
    var types = this.enabledCardTypes(deluxe);
    var total = 0, done = 0;
    this.items.forEach(function (it) {
      var ct = reg.get(it.type);
      if (types.indexOf(it.type) < 0 || !ct || !ct.isPlayable(it)) return;
      total += 1;
      if (ct.isTranslated(it, lang)) done += 1;
    });
    return { total: total, done: done };
  };

  MP.content = { load: load, mergeOverlay: mergeOverlay, makeLocalizer: makeLocalizer, isLocalized: isLocalized, preview: !!PREVIEW };
})(window.MP = window.MP || {});
