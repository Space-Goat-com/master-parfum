/*
 * Booklet text renderer. Chapter texts and facet pages are stored as plain
 * strings (one per language) with a tiny markup, so translators and the
 * back-office only ever edit text:
 *
 *   blank line          new paragraph
 *   ## Title            sub-heading
 *   - item              bullet list (consecutive lines)
 *   > quote             quotation (for example the brain's "Je sens…")
 *   | a | b | c |       table row; the first row is the header
 *   [[image:key]]       picture listed in the chapter's "images" map
 *   **bold**  *italic*  inline emphasis
 *
 * Everything is escaped first, so a text can never inject HTML.
 */
(function (MP) {
  'use strict';
  var esc = MP.util.esc;

  function inline(s) {
    return esc(s)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*\s][^*]*?)\*(?!\*)/g, '$1<em>$2</em>');
  }

  /**
   * @param {string} text   the markup
   * @param {function} image  key → { src, alt } or null
   */
  function render(text, image) {
    var blocks = String(text || '').replace(/\r\n/g, '\n').split(/\n\s*\n/);
    return blocks.map(function (block) {
      var lines = block.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
      if (!lines.length) return '';
      var first = lines[0], m;
      if ((m = /^\[\[image:([\w-]+)\]\]$/.exec(first)) && lines.length === 1) {
        var im = image && image(m[1]);
        return im ? '<figure class="b-fig"><img src="' + esc(im.src) + '" alt="' + esc(im.alt || '') + '" loading="lazy"></figure>' : '';
      }
      if (/^##\s/.test(first) && lines.length === 1) return '<h3>' + inline(first.replace(/^##\s+/, '')) + '</h3>';
      if (lines.every(function (l) { return /^-\s/.test(l); })) {
        return '<ul>' + lines.map(function (l) { return '<li>' + inline(l.replace(/^-\s+/, '')) + '</li>'; }).join('') + '</ul>';
      }
      if (lines.every(function (l) { return /^>\s?/.test(l); })) {
        return '<blockquote>' + lines.map(function (l) { return inline(l.replace(/^>\s?/, '')); }).join('<br>') + '</blockquote>';
      }
      if (lines.every(function (l) { return /^\|.*\|$/.test(l); })) {
        var rows = lines.map(function (l) { return l.slice(1, -1).split('|').map(function (x) { return x.trim(); }); });
        return '<div class="b-table"><table><thead><tr>' + rows[0].map(function (x) { return '<th>' + inline(x) + '</th>'; }).join('') +
          '</tr></thead><tbody>' + rows.slice(1).map(function (r) {
            return '<tr>' + r.map(function (x) { return '<td>' + inline(x) + '</td>'; }).join('') + '</tr>';
          }).join('') + '</tbody></table></div>';
      }
      return '<p>' + lines.map(inline).join('<br>') + '</p>';
    }).join('');
  }

  MP.booklet = { render: render, inline: inline };
})(window.MP = window.MP || {});
