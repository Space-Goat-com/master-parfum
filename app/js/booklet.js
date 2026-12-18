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
 *   [[image:key]]       picture listed in the chapter's "images" map; its
 *                       optional "labels" are written over it, so a diagram's
 *                       words are translated like any other text
 *   [[widget:name]]     a block drawn by the app (for example the facet pyramid)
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
   * A picture, with its labels drawn as text over it. Labels are kept out of
   * the image file so they can be translated: each one is placed at x/y, in %
   * of the picture's width and height. align "end" puts the end of the text
   * at x (a label on the left of a leader line), "start" puts its start there.
   */
  function figure(im) {
    var labels = (im.labels || []).filter(function (l) { return l && l.text; });
    return '<figure class="b-fig' + (labels.length ? ' labelled' : '') + (im.layout ? ' b-fig-' + esc(im.layout) : '') + '"><div class="b-fig-in"><img src="' + esc(im.src) + '" alt="' + esc(im.alt || '') + '" loading="lazy">' +
      labels.map(function (l) {
        var side = l.align === 'end' ? 'right:' + (100 - l.x) + '%' : 'left:' + l.x + '%';
        return '<span class="b-label' + (l.strong ? ' strong' : '') + (l.align === 'end' ? ' end' : '') + '" style="' + side + ';top:' + l.y + '%" aria-hidden="true">' + esc(l.text) + '</span>';
      }).join('') + '</div></figure>';
  }

  /**
   * @param {string} text   the markup
   * @param {function} image  key → { src, alt, layout, labels: [{ x, y, align, strong, text }] } or null
   * @param {object} widgets  name → function returning HTML, for [[widget:name]]
   */
  function render(text, image, widgets) {
    var blocks = String(text || '').replace(/\r\n/g, '\n').split(/\n\s*\n/);
    return blocks.map(function (block) {
      var lines = block.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
      if (!lines.length) return '';
      var first = lines[0], m;
      if ((m = /^\[\[image:([\w-]+)\]\]$/.exec(first)) && lines.length === 1) {
        var im = image && image(m[1]);
        return im ? figure(im) : '';
      }
      if ((m = /^\[\[widget:([\w-]+)\]\]$/.exec(first)) && lines.length === 1) {
        return widgets && widgets[m[1]] ? widgets[m[1]]() : '';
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

  /**
   * Pyramid icon for a note level: the top, middle or bottom band is filled.
   * level: "top" | "heart" | "base".
   */
  function pyramidIcon(level) {
    // Same split as the reference drawing: tip, middle band, wide base.
    var band = { top: 'M12 1.5 L15.71 8.4 L8.29 8.4 Z', heart: 'M8.29 8.4 L15.71 8.4 L18.89 14.3 L5.11 14.3 Z', base: 'M5.11 14.3 L18.89 14.3 L22.6 21.2 L1.4 21.2 Z' };
    return '<svg class="pyr-icon pyr-' + level + '" viewBox="0 0 24 22" width="22" height="20" aria-hidden="true">' +
      '<path d="M12 1.5 L22.6 21.2 L1.4 21.2 Z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>' +
      '<path d="' + band[level] + '" fill="currentColor"/></svg>';
  }

  MP.booklet = { render: render, figure: figure, inline: inline, pyramidIcon: pyramidIcon };
})(window.MP = window.MP || {});
