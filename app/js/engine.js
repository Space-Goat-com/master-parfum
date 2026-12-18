/*
 * Master Parfums game engine.
 *
 * Pure logic, no DOM and no randomness: every function takes a state and
 * returns a new one. Random choices (which tile, which level, which card) are
 * made by the caller with the helpers at the bottom and passed in as actions,
 * so a game can be replayed, saved, resumed, or later synced between phones.
 *
 * Everything a rule can change is read from the rule-set JSON (rules/*.json).
 */
(function (MP) {
  'use strict';

  var PHASES = ['handoff', 'chooseTile', 'chooseLevel', 'draw', 'question', 'result', 'over'];

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  /**
   * Create a new game.
   * opts.rules    rule-set object (from rules/*.json)
   * opts.players  array of display names, or of { name, level } when each player
   *               plays at a fixed level (rules.turn.level "perPlayer"), in play order
   * opts.tiles    array of { id, kind: 'category'|'cardType', needsLevel, countsForGoal }
   * opts.levelPoints  { l1: 1, l2: 2, l3: 3 } from the content bank
   * opts.options  free-form table options (language, deluxe, ...), stored as is.
   *               options.rounds overrides rules.end.rounds when the rule allows it
   *               (rules.end.adjustable).
   */
  function createGame(opts) {
    var rules = clone(opts.rules);
    var levelPoints = clone(opts.levelPoints || {});
    if (rules.scoring && rules.scoring.pointsByLevel && typeof rules.scoring.pointsByLevel === 'object') {
      Object.keys(rules.scoring.pointsByLevel).forEach(function (k) { levelPoints[k] = rules.scoring.pointsByLevel[k]; });
    }
    var end = rules.end || {};
    var opt = opts.options || {};
    if (end.type === 'rounds' && end.adjustable && opt.rounds) {
      end.rounds = Math.max(end.adjustable.min || 1, Math.min(end.adjustable.max || 99, Number(opt.rounds) || end.rounds));
    }
    return {
      v: 1,
      rules: rules,
      options: clone(opts.options || {}),
      tiles: clone(opts.tiles),
      levelPoints: levelPoints,
      players: opts.players.map(function (pl, i) {
        var o = typeof pl === 'string' ? { name: pl } : pl;
        // scores: points per tile. cells: right answers per tile and level, for the pie gauge.
        return { id: 'p' + (i + 1), name: o.name, level: o.level || null, scores: {}, cells: {}, total: 0, correct: 0, answered: 0 };
      }),
      turn: 0,
      round: 1,
      streak: 0,
      bonus: false,
      phase: opts.players.length > 1 ? 'handoff' : 'chooseTile',
      current: null,
      used: {},
      log: [],
      winners: null,
      startedAt: opts.now || null
    };
  }

  function tileById(state, id) {
    for (var i = 0; i < state.tiles.length; i++) if (state.tiles[i].id === id) return state.tiles[i];
    return null;
  }

  function currentPlayer(state) { return state.players[state.turn]; }

  function pointsFor(state, current, outcome) {
    var s = state.rules.scoring || {};
    if (outcome === 'wrong') return s.wrong || 0;
    if (outcome === 'timeout') return s.timeout || 0;
    if (outcome === 'skipped') return 0;
    if (current.level) return state.levelPoints[current.level] || 1;
    var ctp = s.cardTypePoints || {};
    return ctp[current.itemType] != null ? ctp[current.itemType] : 1;
  }

  function levelKeys(state) { return Object.keys(state.levelPoints).sort(); }

  /** Right answers of a player on a tile, at one level (or all levels when level is omitted). */
  function cellCount(player, tileId, level) {
    var c = (player.cells || {})[tileId] || {};
    if (level) return c[level] || 0;
    return Object.keys(c).reduce(function (n, k) { return n + c[k]; }, 0);
  }

  /**
   * True when a player has nothing left to win on a tile:
   * - end "allLevels": a right answer at every level of that category;
   * - otherwise, the tile's gauge is full (rules.scoring.capPerTile).
   */
  function tileComplete(state, player, tile) {
    var end = state.rules.end || {};
    if (end.type === 'allLevels') {
      return !!tile.countsForGoal && levelKeys(state).every(function (lv) { return cellCount(player, tile.id, lv) > 0; });
    }
    var cap = state.rules.scoring && state.rules.scoring.capPerTile;
    return cap != null && (player.scores[tile.id] || 0) >= cap;
  }

  function goalReached(state, player) {
    var end = state.rules.end || { type: 'none' };
    if (end.type === 'allLevels') {
      var goal = state.tiles.filter(function (t) { return t.countsForGoal; });
      return goal.length > 0 && goal.every(function (t) { return tileComplete(state, player, t); });
    }
    if (end.type === 'allCategoriesReach') {
      var goalTiles = state.tiles.filter(function (t) { return t.countsForGoal; });
      return goalTiles.length > 0 && goalTiles.every(function (t) { return (player.scores[t.id] || 0) >= end.target; });
    }
    if (end.type === 'totalReaches') return player.total >= end.target;
    return false;
  }

  function standings(state) {
    return state.players.slice().sort(function (a, b) {
      return (b.total - a.total) || (b.correct - a.correct) || a.id.localeCompare(b.id);
    });
  }

  function finish(state, winners) {
    state.phase = 'over';
    if (winners) { state.winners = winners; return state; }
    var ranked = standings(state);
    var best = ranked.length ? ranked[0].total : 0;
    state.winners = state.rules.showScores === false ? [] :
      ranked.filter(function (p) { return p.total === best && best > 0; }).map(function (p) { return p.id; });
    return state;
  }

  /** The reducer. Returns a new state; the input is never modified. */
  function reduce(prev, action) {
    var state = clone(prev);
    var p = currentPlayer(state);
    switch (action.type) {

      case 'READY':
        if (state.phase !== 'handoff') return prev;
        state.phase = 'chooseTile';
        return state;

      case 'CHOOSE_TILE': {
        if (state.phase !== 'chooseTile') return prev;
        var tile = tileById(state, action.tileId);
        if (!tile) return prev;
        state.current = { tileId: tile.id, level: null, itemId: null, itemType: null, outcome: null, points: 0 };
        state.phase = tile.needsLevel ? 'chooseLevel' : 'draw';
        // Each player plays at the level they picked at the start of the game.
        if (tile.needsLevel && (state.rules.turn || {}).level === 'perPlayer' && p.level && state.levelPoints[p.level]) {
          state.current.level = p.level;
          state.phase = 'draw';
        }
        return state;
      }

      case 'CHOOSE_LEVEL':
        if (state.phase !== 'chooseLevel' || !state.levelPoints[action.level]) return prev;
        state.current.level = action.level;
        state.phase = 'draw';
        return state;

      case 'BACK':
        // Undo a tile choice before a card is drawn (also used when no card is left).
        if (state.phase !== 'chooseLevel' && state.phase !== 'draw') return prev;
        state.current = null;
        state.phase = 'chooseTile';
        return state;

      case 'DRAW':
        if (state.phase !== 'draw') return prev;
        (action.reshuffled || []).forEach(function (id) { delete state.used[id]; });
        state.current.itemId = action.itemId;
        state.current.itemType = action.itemType;
        state.used[action.itemId] = true;
        state.phase = 'question';
        return state;

      case 'RESOLVE': {
        if (state.phase !== 'question') return prev;
        var outcome = action.outcome; // correct | wrong | timeout | skipped
        var pts = pointsFor(state, state.current, outcome);
        var cap = state.rules.scoring && state.rules.scoring.capPerTile;
        var tid = state.current.tileId;
        var before = p.scores[tid] || 0;
        var after = before + pts;
        if (cap != null && after > cap) after = Math.max(before, cap);
        if (after < 0) after = 0;
        var gained = after - before;
        p.scores[tid] = after;
        p.total += gained;
        if (outcome !== 'skipped') p.answered += 1;
        if (outcome === 'correct') {
          p.correct += 1;
          if (state.current.level) {
            p.cells = p.cells || {};
            var cell = p.cells[tid] = p.cells[tid] || {};
            cell[state.current.level] = (cell[state.current.level] || 0) + 1;
          }
        }
        state.current.outcome = outcome;
        state.current.points = gained;
        state.current.answer = action.answer == null ? null : action.answer;
        state.log.push({ round: state.round, player: p.id, tile: tid, level: state.current.level,
          item: state.current.itemId, outcome: outcome, points: gained });
        state.phase = 'result';
        return state;
      }

      case 'NEXT': {
        if (state.phase !== 'result') return prev;
        var last = state.current;
        state.current = null;
        if (goalReached(state, p)) return finish(state, [p.id]);

        var t = state.rules.turn || {};
        if (last && last.outcome === 'correct' && t.extraTurnOnCorrect && state.streak < (t.maxExtraTurns || 0)) {
          state.streak += 1;
          state.bonus = true;
          state.phase = 'chooseTile';
          return state;
        }
        state.streak = 0;
        state.bonus = false;
        state.turn = (state.turn + 1) % state.players.length;
        if (state.turn === 0) state.round += 1;
        var end = state.rules.end || {};
        if (end.type === 'rounds' && state.round > end.rounds) return finish(state);
        state.phase = state.players.length > 1 ? 'handoff' : 'chooseTile';
        return state;
      }

      case 'END_GAME':
        if (state.phase === 'over') return prev;
        return finish(state);

      default:
        return prev;
    }
  }

  /* ---------- helpers for the caller (they use randomness) ---------- */

  function randomOf(list, rng) { return list[Math.floor((rng || Math.random)() * list.length)]; }

  function shuffle(list, rng) {
    var a = list.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor((rng || Math.random)() * (i + 1));
      var x = a[i]; a[i] = a[j]; a[j] = x;
    }
    return a;
  }

  /**
   * Pick a card from the candidates, preferring ones not played yet.
   * Returns { itemId, itemType, reshuffled } or null when nothing can be played.
   */
  function pickItem(state, candidates, rng) {
    if (!candidates.length) return null;
    var fresh = candidates.filter(function (it) { return !state.used[it.id]; });
    var reshuffled = [];
    if (!fresh.length) {
      if ((state.rules.deck || {}).whenEmpty !== 'reshuffle') return null;
      fresh = candidates;
      reshuffled = candidates.map(function (it) { return it.id; });
    }
    var it = randomOf(fresh, rng);
    return { itemId: it.id, itemType: it.type, reshuffled: reshuffled };
  }

  /**
   * Draw a tile at random for the current player (rules.turn.category "random").
   * rules.turn.randomFrom "goal" draws only quiz categories, otherwise every tile.
   * rules.turn.preferOpen skips the tiles the player has already completed.
   * playable(tile) lets the caller leave out tiles with no card to play.
   */
  function pickRandomTile(state, playable, rng) {
    var t = state.rules.turn || {}, p = currentPlayer(state);
    var list = state.tiles.filter(function (x) { return (t.randomFrom !== 'goal' || x.countsForGoal) && (!playable || playable(x)); });
    if (t.preferOpen) {
      var open = list.filter(function (x) { return !tileComplete(state, p, x); });
      if (open.length) list = open;
    }
    return list.length ? randomOf(list, rng) : null;
  }

  /** Seconds allowed for the current card, or null for no timer. */
  function timerFor(state) {
    var t = state.rules.timer;
    if (t == null) return null;
    if (typeof t === 'number') return t;
    var c = state.current || {};
    if (c.level && t[c.level] != null) return t[c.level];
    if (c.itemType && t[c.itemType] != null) return t[c.itemType];
    return t['default'] != null ? t['default'] : null;
  }

  MP.engine = {
    PHASES: PHASES,
    createGame: createGame,
    reduce: reduce,
    currentPlayer: currentPlayer,
    tileById: tileById,
    standings: standings,
    goalReached: goalReached,
    tileComplete: tileComplete,
    cellCount: cellCount,
    levelKeys: levelKeys,
    pickRandomTile: pickRandomTile,
    pickItem: pickItem,
    timerFor: timerFor,
    randomOf: randomOf,
    shuffle: shuffle
  };
})(window.MP = window.MP || {});
