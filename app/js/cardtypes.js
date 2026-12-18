/*
 * Card type registry.
 *
 * A card type tells the app three things about the cards of one `type` in the
 * question bank:
 *   isPlayable(item)          can it be played at all (text present, answer known)
 *   isTranslated(item, lang)  is the text the player reads available in `lang`
 *   render(ctx)               draw the card face and call ctx.resolve(outcome, answer)
 *   renderResult(ctx)         the answer side shown after resolving (HTML string)
 *
 * resolver: 'auto' when the app checks the answer, 'judged' when the table
 * decides (smelling, creating). Add a new card type by calling
 * MP.cardTypes.register({...}) in a new file and listing the type in
 * app.config.json → decks. The engine does not need to change.
 */
(function (MP) {
  'use strict';
  var esc = MP.util.esc, escBr = MP.util.escBr, on = MP.util.on;
  var registry = {};

  function register(def) { registry[def.id] = def; }
  function get(id) { return registry[id]; }

  /** "FR" badge when a text is shown in another language than the player's. */
  function text(obj, L, tag, cls) {
    var r = L.cl(obj);
    var badge = r.lang && r.lang !== L.lang
      ? ' <span class="lang-badge" title="' + esc(L.t('notTranslated')) + '">' + esc(r.lang.toUpperCase()) + '</span>' : '';
    tag = tag || 'span';
    return '<' + tag + (cls ? ' class="' + cls + '"' : '') + '>' + escBr(r.text) + badge + '</' + tag + '>';
  }

  function sameSet(a, b) {
    if (a.length !== b.length) return false;
    var s = {}; a.forEach(function (x) { s[String(x)] = true; });
    return b.every(function (x) { return s[String(x)]; });
  }

  function judgedButtons(L) {
    return '<div class="judge">' +
      '<p class="hint">' + esc(L.t('judgePrompt')) + '</p>' +
      '<button class="btn ok" data-action="judge" data-arg="correct">' + esc(L.t('judgeCorrect')) + '</button>' +
      '<button class="btn ko" data-action="judge" data-arg="wrong">' + esc(L.t('judgeWrong')) + '</button></div>';
  }

  function facetName(content, L, key) { var f = content.bank.facets[key]; return f ? L.c(f.name) : key; }

  function penTable(content, L) {
    var facets = content.bank.facets;
    return '<ol class="pen-table">' + Object.keys(facets)
      .sort(function (a, b) { return facets[a].pen - facets[b].pen; })
      .map(function (k) {
        return '<li><span class="pen-dot" style="--c:' + esc((content.config.facetColors || {})[k] || '#999') + '">' +
          facets[k].pen + '</span>' + esc(L.c(facets[k].name)) + '</li>';
      }).join('') + '</ol>';
  }

  /* ---------------- Quiz: multiple choice, true/false, yes/no, open ---------------- */
  // format "open": no choices (riddles such as "Je suis…", or "name this
  // perfume"). The player answers out loud and the table judges.
  function hasText(obj) { return !!obj && Object.keys(obj).some(function (k) { return obj[k]; }); }
  function quizMedia(ctx) {
    var it = ctx.item, img = it.media && it.media.image ? ctx.content.mediaUrl(it.media.image) : null;
    return img ? '<figure class="media"><img src="' + esc(img) + '" alt="' + esc(it.media.note || '') + '">' +
      (it.media.credit ? '<figcaption>' + esc(it.media.credit) + '</figcaption>' : '') + '</figure>' : '';
  }
  register({
    id: 'quiz',
    resolver: function (it) { return it.format === 'open' ? 'judged' : 'auto'; },
    isPlayable: function (it) {
      if (it.status !== 'playable' || !hasText(it.question)) return false;
      if (it.format === 'open') return hasText(it.answer);
      return Array.isArray(it.choices) && it.choices.length > 1 && Array.isArray(it.correct) && it.correct.length > 0;
    },
    isTranslated: function (it, lang) {
      if (!(it.question && it.question[lang])) return false;
      if (it.format === 'open') return !!(it.answer && it.answer[lang]);
      return it.choices.every(function (c) { return c.text && c.text[lang]; });
    },
    render: function (ctx) {
      var it = ctx.item, L = ctx.L;
      var hint = hasText(it.hint) ? text(it.hint, L, 'p', 'hint q-hint') : '';
      if (it.format === 'open') {
        ctx.el.innerHTML = text(it.question, L, 'h2') + quizMedia(ctx) + hint +
          '<p class="hint">' + esc(L.t('sayAnswer')) + '</p>' +
          '<button class="btn primary" data-action="reveal">' + esc(L.t('showAnswer')) + '</button>' +
          '<div class="reveal" hidden></div>';
        var reveal = function (timedOut) {
          var box = ctx.el.querySelector('.reveal');
          if (!box.hidden) return;
          ctx.stopTimer();
          box.innerHTML = (timedOut ? '<p class="timeout">' + esc(L.t('timeUp')) + '</p>' : '') +
            '<div class="fact">' + text(it.answer, L, 'p', 'answer') + '</div>' + judgedButtons(L);
          box.hidden = false;
          ctx.el.querySelector('[data-action="reveal"]').hidden = true;
          on(box, { judge: function (o) { ctx.resolve(o, null); } });
        };
        on(ctx.el, { reveal: function () { reveal(false); } });
        return { onTimeout: function () { reveal(true); } };
      }
      var tf = it.format === 'true_false' || it.format === 'yes_no';
      ctx.el.innerHTML =
        text(it.question, L, 'h2') + quizMedia(ctx) + hint +
        '<div class="choices' + (tf ? ' tf' : '') + '">' +
        it.choices.map(function (c, i) {
          var letter = tf ? '' : '<span class="letter">' + String.fromCharCode(65 + i) + '</span>';
          return '<button class="btn choice" data-action="pick" data-arg="' + esc(c.id) + '">' + letter + text(c.text, L) + '</button>';
        }).join('') + '</div>' +
        '<button class="btn primary validate" data-action="validate" disabled>' + esc(L.t('validate')) + '</button>';
      // Tap a choice to select it (tap another to change your mind), then
      // validate: the result screen says right or wrong and shows the fact.
      var picked = null;
      var validateBtn = ctx.el.querySelector('[data-action="validate"]');
      on(ctx.el, {
        pick: function (id, el) {
          picked = id;
          Array.prototype.forEach.call(ctx.el.querySelectorAll('.btn.choice'), function (b) { b.classList.remove('selected'); });
          el.classList.add('selected');
          validateBtn.disabled = false;
        },
        validate: function () {
          if (picked === null) return;
          ctx.resolve(it.correct.indexOf(picked) >= 0 ? 'correct' : 'wrong', picked);
        }
      });
      return { onTimeout: function () { ctx.resolve('timeout', null); } };
    },
    renderResult: function (ctx) {
      var it = ctx.item, L = ctx.L, picked = ctx.current.answer;
      var expl = L.c(it.explanation);
      var fact = expl ? '<div class="fact"><strong>' + esc(L.t('didYouKnow')) + '</strong>' + text(it.explanation, L, 'p') + '</div>' : '';
      if (it.format === 'open') {
        return text(it.question, L, 'p', 'q-recall') + '<div class="fact">' + text(it.answer, L, 'p', 'answer') + '</div>' + fact;
      }
      var list = '<div class="choices result">' + it.choices.map(function (c) {
        var cls = it.correct.indexOf(c.id) >= 0 ? 'good' : (c.id === picked ? 'bad' : 'dim');
        return '<div class="choice-result ' + cls + '">' + text(c.text, L) + '</div>';
      }).join('') + '</div>';
      var ans = L.c(it.answer);
      return text(it.question, L, 'p', 'q-recall') + list +
        (fact || (ans ? '<div class="fact">' + text(it.answer, L, 'p') + '</div>' : ''));
    }
  });

  /* ---------------- À vos nez ! smell challenges (deluxe) ---------------- */
  register({
    id: 'smell_challenge',
    resolver: function (it) { return it.challengeKind === 'pick_pen' ? 'auto' : 'judged'; },
    isPlayable: function (it) {
      if (it.status !== 'playable' || !it.prompt) return false;
      if (it.challengeKind === 'pick_pen') return Array.isArray(it.pens) && Array.isArray(it.correctPens) && it.correctPens.length > 0;
      return true;
    },
    isTranslated: function (it, lang) { return !!(it.prompt && it.prompt[lang]); },
    render: function (ctx) {
      var it = ctx.item, L = ctx.L, content = ctx.content;
      var head = text(it.prompt, L, 'h2');
      if (it.challengeKind === 'pick_pen') {
        var multi = it.correctPens.length > 1;
        var chosen = [];
        ctx.el.innerHTML = head +
          (multi ? '<p class="hint">' + esc(L.t('pickPens', { n: it.correctPens.length })) + '</p>' : '') +
          '<div class="pens">' + it.pens.map(function (n) {
            return '<button class="btn pen" data-action="pen" data-arg="' + n + '"><span class="pen-num">' + n + '</span>' +
              esc(L.t('pen')) + '</button>';
          }).join('') + '</div>' +
          (multi ? '<button class="btn primary" data-action="confirm" disabled>' + esc(L.t('confirm')) + '</button>' : '');
        var confirmBtn = ctx.el.querySelector('[data-action="confirm"]');
        on(ctx.el, {
          pen: function (n, el) {
            n = Number(n);
            if (!multi) { ctx.resolve(it.correctPens.indexOf(n) >= 0 ? 'correct' : 'wrong', [n]); return; }
            var i = chosen.indexOf(n);
            if (i >= 0) { chosen.splice(i, 1); el.classList.remove('selected'); }
            else if (chosen.length < it.correctPens.length) { chosen.push(n); el.classList.add('selected'); }
            confirmBtn.disabled = chosen.length !== it.correctPens.length;
          },
          confirm: function () { ctx.resolve(sameSet(chosen, it.correctPens) ? 'correct' : 'wrong', chosen.slice()); }
        });
        return { onTimeout: function () { ctx.resolve('timeout', null); } };
      }
      // Judged kinds: the player answers out loud, then the table checks.
      ctx.el.innerHTML = head +
        (it.pens && it.pens.length ? '<p class="pens-inline">' + it.pens.map(function (n) {
          return '<span class="pen-num">' + n + '</span>'; }).join('') + '</p>' : '') +
        '<p class="hint">' + esc(L.t('sayAnswer')) + '</p>' +
        '<button class="btn primary" data-action="reveal">' + esc(L.t('showAnswer')) + '</button>' +
        '<div class="reveal" hidden></div>';
      function reveal(timedOut) {
        var box = ctx.el.querySelector('.reveal');
        if (!box.hidden) return;
        ctx.stopTimer();
        var exp = (it.expectedFacets || []).map(function (k) { return facetName(content, L, k); }).join(', ');
        box.innerHTML = (timedOut ? '<p class="timeout">' + esc(L.t('timeUp')) + '</p>' : '') +
          '<div class="fact">' + (exp ? '<p><strong>' + esc(L.t('expectedFacet')) + '</strong> ' + esc(exp) + '</p>' : '') +
          text(it.answer, L, 'p') +
          (it.challengeKind === 'identify_facet_random' ? penTable(content, L) : '') + '</div>' + judgedButtons(L);
        box.hidden = false;
        ctx.el.querySelector('[data-action="reveal"]').hidden = true;
        on(box, { judge: function (o) { ctx.resolve(o, null); } });
      }
      on(ctx.el, { reveal: function () { reveal(false); } });
      return { onTimeout: function () { reveal(true); } };
    },
    renderResult: function (ctx) {
      var it = ctx.item, L = ctx.L;
      if (it.challengeKind !== 'pick_pen') return '';
      return text(it.prompt, L, 'p', 'q-recall') +
        '<div class="fact"><p><strong>' + esc(L.t('rightPens')) + '</strong> ' + it.correctPens.join(' + ') + ' · ' +
        esc(it.expectedFacets.map(function (k) { return facetName(ctx.content, L, k); }).join(', ')) + '</p>' +
        text(it.answer, L, 'p') + '</div>';
    }
  });

  /* ---------------- Créez un parfum (deluxe) ----------------
   * The card guides the player line by line on the blotter, from the row of the
   * CRÉEZ UN PARFUM table (booklet p.22-23) stored on the card as tablePens:
   * the ticked pens are sorted by note (pens 1-4 top, 5-8 heart, 9-12 base,
   * from facets[].pyramid). The family's dominantPen is starred.
   */
  function penInfo(content) {
    var f = content.bank.facets, out = {};
    Object.keys(f).forEach(function (k) { out[f[k].pen] = { key: k, facet: f[k], color: (content.config.facetColors || {})[k] || '#999', tint: (content.config.facetTints || {})[k] || '#f3eee8' }; });
    return out;
  }
  /** { top: [pens], heart: [pens], base: [pens], baseFallback: bool, dominant: pen } */
  function perfumePlan(content, it) {
    var pens = penInfo(content), fam = content.bank.perfumeFamilies[it.family] || {};
    var by = { top: [], heart: [], base: [] };
    (it.tablePens || []).forEach(function (n) { var p = pens[n]; if (p && by[p.facet.pyramid]) by[p.facet.pyramid].push(n); });
    var plan = { top: by.top, heart: by.heart, base: by.base, baseFallback: false, topFallback: false, dominant: fam.dominantPen || null };
    if (!plan.base.length) { plan.base = by.heart.slice(); plan.baseFallback = true; }
    if (!plan.top.length) { plan.top = by.heart.slice(); plan.topFallback = true; }
    return plan;
  }

  function penChip(content, L, n, line, selected, dominant) {
    var p = penInfo(content)[n];
    var img = p.facet.image ? '<img src="' + esc(content.mediaUrl(p.facet.image)) + '" alt="">' : '';
    return '<button type="button" class="pchip' + (selected ? ' sel' : '') + '" style="--c:' + esc(p.color) + ';--t:' + esc(p.tint) + '" data-action="pick" data-arg="' + line + ':' + n + '"' +
      ' aria-pressed="' + (selected ? 'true' : 'false') + '">' + img + '<span class="pen-dot">' + n + '</span>' + esc(L.c(p.facet.name)) +
      (n === dominant ? ' <span class="star" title="' + esc(L.t('cpDominant')) + '">★</span>' : '') + '</button>';
  }

  /** The family's row of the booklet table: 12 pens, ticked or not. */
  function tableRow(content, L, it, dominant) {
    var pens = penInfo(content), ticked = {};
    (it.tablePens || []).forEach(function (n) { ticked[n] = true; });
    var fam = content.bank.perfumeFamilies[it.family] || {};
    return '<div class="cp-row" style="--fc:' + esc(fam.color || '#999') + ';--ft:' + esc(fam.tint || '#f3eee8') + '">' + Object.keys(pens).map(Number).sort(function (a, b) { return a - b; }).map(function (n) {
      return '<span class="cp-cell' + (ticked[n] ? ' on' : '') + (n === dominant ? ' dom' : '') + '" style="--c:' + esc(pens[n].color) + '" title="' + esc(L.c(pens[n].facet.name)) + '">' +
        '<b>' + n + '</b><i>' + (n === dominant ? '★' : ticked[n] ? '●' : '') + '</i></span>';
    }).join('') + '</div>';
  }

  register({
    id: 'create_perfume',
    resolver: 'judged',
    isPlayable: function (it) { return it.status === 'playable' && !!it.targetLabel; },
    isTranslated: function (it, lang) { return !!(it.targetLabel && it.targetLabel[lang]); },
    perfumePlan: perfumePlan,
    render: function (ctx) {
      var it = ctx.item, L = ctx.L, content = ctx.content, ct = content.bank.cardTypes.create_perfume || {};
      var instr = L.c(ct.instructions).replace('{family}', L.c(it.targetLabel));
      var plan = perfumePlan(content, it), pens = penInfo(content);
      if (!it.tablePens || !it.tablePens.length) plan = null;
      var pick = { top: null, heart: null, base: null };
      if (plan) {
        if (plan.top.length === 1) pick.top = plan.top[0];
        if (plan.heart.length === 1) pick.heart = plan.heart[0];
        if (plan.base.length === 1) pick.base = plan.base[0];
      }
      var icon = function (l) { return MP.booklet ? MP.booklet.pyramidIcon(l) : ''; };
      function step(line, title, hint, list, extra) {
        return '<section class="cp-step"><h4>' + icon(line) + ' ' + esc(title) + '</h4><p>' + esc(hint) + '</p>' + (extra || '') +
          '<div class="cp-chips">' + list.map(function (n) { return penChip(content, L, n, line, pick[line] === n, plan.dominant); }).join('') + '</div></section>';
      }
      function blotter() {
        var lines = [['top', 1], ['heart', 2], ['heart', 3], ['base', 4]];
        return '<div class="blotter" aria-label="' + esc(L.t('cpBlotter')) + '"><b>' + esc(L.t('cpBlotter')) + '</b>' + lines.map(function (x) {
          var n = pick[x[0]], col = n ? pens[n].color : '';
          return '<div class="bl-line"><span class="bl-n">' + x[1] + '</span><span class="bl-dash' + (n ? ' on' : '') + '"' + (n ? ' style="--c:' + esc(col) + '"' : '') + '></span>' +
            '<span class="bl-p">' + (n ? esc(L.t('penLabel', { n: n })) : '…') + '</span></div>';
        }).join('') + '</div>';
      }
      function draw() {
        var guide = plan ? '<div class="cp-wrap"><div>' +
          step('top', L.t('cpLine1'), L.t('cpPickTop'), plan.top) +
          step('heart', L.t('cpLines23'), L.t('cpPickHeart'), plan.heart) +
          step('base', L.t('cpLine4'), L.t('cpPickBase'), plan.base, plan.baseFallback ? '<p class="cp-note">' + esc(L.t('cpBaseFallback')) + '</p>' : '') +
          (plan.dominant && (it.tablePens || []).indexOf(plan.dominant) >= 0 ? '<p class="cp-dom">★ ' + esc(L.t('cpDominant')) + '</p>' : '') +
          '</div>' + blotter() + '</div>' +
          '<p class="cp-warn">' + esc(L.t('cpWarn')) + '</p>' +
          '<details class="cp-more"><summary>' + esc(L.t('cpTableRow')) + '</summary>' + tableRow(content, L, it, plan.dominant) + '</details>' +
          '<details class="cp-more"><summary>' + esc(L.t('cpFullRule')) + '</summary><div class="instructions">' + escBr(instr) + '</div></details>'
          : '<div class="instructions">' + escBr(instr) + '</div>';
        return text(it.targetLabel, L, 'h2') + guide;
      }
      ctx.el.innerHTML = '<div class="cp"></div><button class="btn primary" data-action="done">' + esc(L.t(plan ? 'cpDone' : 'perfumeDone')) + '</button><div class="reveal" hidden></div>';
      var host = ctx.el.querySelector('.cp');
      function paint() {
        var open = Array.prototype.map.call(host.querySelectorAll('details'), function (d) { return d.open; });
        host.innerHTML = draw();
        host.querySelectorAll('details').forEach(function (d, i) { d.open = !!open[i]; });
        on(host, { pick: function (arg) { var x = arg.split(':'); pick[x[0]] = Number(x[1]); paint(); } });
      }
      paint();
      function reveal(timedOut) {
        var box = ctx.el.querySelector('.reveal');
        if (!box.hidden) return;
        ctx.stopTimer();
        var recipe = plan && (pick.top || pick.heart || pick.base)
          ? '<p><strong>' + esc(L.t('cpRecipe')) + '</strong> ' + [pick.top, pick.heart, pick.heart, pick.base].map(function (n) { return n || '?'; }).join(' · ') + '</p>' : '';
        box.innerHTML = (timedOut ? '<p class="timeout">' + esc(L.t('timeUp')) + '</p>' : '') +
          '<div class="fact">' + recipe + '<p>' + esc(L.t('cpJudge')) + '</p></div>' + judgedButtons(L);
        box.hidden = false;
        ctx.el.querySelector('[data-action="done"]').hidden = true;
        on(box, { judge: function (o) { ctx.resolve(o, plan ? { pens: [pick.top, pick.heart, pick.heart, pick.base] } : null); } });
      }
      on(ctx.el, { done: function () { reveal(false); } });
      return { onTimeout: function () { reveal(true); } };
    },
    renderResult: function () { return ''; }
  });

  MP.cardTypes = { register: register, get: get, all: function () { return registry; } };
})(window.MP = window.MP || {});
