# Back-office

A page for editing the game content without touching JSON by hand: questions, choices, the right answer, the “Did you know?” fact, pictures, and every translation, side by side. It also edits the interface texts (buttons, titles) and the list of languages.

No server and no account: it reads the same files as the game and gives them back as a zip.

## Open it

- On the published site: `https://<site>/admin/`.
- Locally: serve the repository root (`python3 -m http.server`) and open `http://localhost:8000/admin/`.
- Offline, from a single file: `app/dist/back-office.html` (built by `python3 app/tools/build_standalone.py`, with the current content inside).

## Workflow

1. Edit in **Questions & cards** (filter by category, level, flag, “missing in German”…) and **Interface texts**. Changes are kept in this browser as you type.
2. **Preview in game** opens the game with your draft (`app/?preview=1`, a “PREVIEW” mark shows in the footer). Nothing is published.
3. **Export zip** downloads `question-bank/question-bank.json`, `app/content/translations/*.json`, `app/i18n/*.json` and `app/app.config.json`, laid out like the repository. Unzip at the repository root, run `python3 app/tools/build_standalone.py`, commit and push.

**Facets (pens)** edits the 12 facet pages (booklet p.24–35): texts, photo, page number and pyramid level. **Booklet chapters** edits the first chapters of the booklet and their picture captions.

**Checks** lists questions without a right answer, choices without text, and the translation coverage per language. **Languages** adds a language (it then appears as a column everywhere).

## How the files map

French is the source language and stays in the question bank. Each other language is an overlay file with the same shape (see `app/README.md`). On load the back-office merges the overlays into the bank with the game's own `mergeOverlay`; on export it splits them again. Loading and exporting without changes gives back the same content, so Git diffs only show real edits.

Deleted items are recorded in `retiredIds` in the bank, so their ids are never given to a new question. Pictures uploaded in the back-office are stored inside the bank as small JPEGs; for full-size pictures put the file in `question-bank/media/` and type its path.
