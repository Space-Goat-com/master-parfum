/* Small DOM helpers shared by the card types and the screens. */
(function (MP) {
  'use strict';
  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ESC[c]; }); }
  /** Escape, then keep line breaks. */
  function escBr(s) { return esc(s).replace(/\n/g, '<br>'); }
  /** Bind click handlers: on(root, { action: fn }) for elements with data-action="action". */
  function on(root, handlers) {
    root.querySelectorAll('[data-action]').forEach(function (el) {
      var fn = handlers[el.getAttribute('data-action')];
      if (fn) el.addEventListener('click', function (e) { e.preventDefault(); if (!el.disabled) fn(el.getAttribute('data-arg'), el, e); });
    });
  }
  function $(sel, root) { return (root || document).querySelector(sel); }
  MP.util = { esc: esc, escBr: escBr, on: on, $: $ };
})(window.MP = window.MP || {});
