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

  /* ---------------- Créez un parfum (deluxe) ---------------- */
  register({
    id: 'create_perfume',
    resolver: 'judged',
    isPlayable: function (it) { return it.status === 'playable' && !!it.targetLabel; },
    isTranslated: function (it, lang) { return !!(it.targetLabel && it.targetLabel[lang]); },
    render: function (ctx) {
      var it = ctx.item, L = ctx.L, ct = ctx.content.bank.cardTypes.create_perfume || {};
      var target = L.c(it.targetLabel);
      var instr = L.c(ct.instructions).replace('{family}', target);
      ctx.el.innerHTML = text(it.targetLabel, L, 'h2') +
        '<div class="instructions">' + escBr(instr) + '</div>' +
        '<button class="btn primary" data-action="done">' + esc(L.t('perfumeDone')) + '</button>' +
        '<div class="reveal" hidden></div>';
      function reveal(timedOut) {
        var box = ctx.el.querySelector('.reveal');
        if (!box.hidden) return;
        ctx.stopTimer();
        var pens = it.expectedPens && it.expectedPens.length ? '<p><strong>' + esc(L.t('suggestedPens')) + '</strong> ' + it.expectedPens.join(', ') + '</p>' : '';
        box.innerHTML = (timedOut ? '<p class="timeout">' + esc(L.t('timeUp')) + '</p>' : '') +
          '<div class="fact">' + pens + text(ct.answer, L, 'p') + '</div>' + judgedButtons(L);
        box.hidden = false;
        ctx.el.querySelector('[data-action="done"]').hidden = true;
        on(box, { judge: function (o) { ctx.resolve(o, null); } });
      }
      on(ctx.el, { done: function () { reveal(false); } });
      return { onTimeout: function () { reveal(true); } };
    },
    renderResult: function () { return ''; }
  });

  MP.cardTypes = { register: register, get: get, all: function () { return registry; } };
})(window.MP = window.MP || {});
