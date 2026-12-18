# Master Parfums question bank

`question-bank.json` holds every card from the French print files (31/07/2019) in one structured file that the web app can read. Each piece of text is a per-language object, so a new language is added by filling in a new key next to `fr`. The code does not change.

## What is in it (v1.1.0)

| Card type | Items | State |
|---|---|---|
| Quiz, 4 categories × 10 cards × 3 levels | 120 | All playable. Questions and choices from the FACE cards (`FACE/QUESTIONS QUIZ/`), answers and fun facts from the BACK answer sheets (ROSE, BLEU, VERT, and “Réponses quiz coulisses du parfum” for the yellow deck). |
| À vos nez ! smell challenges | 21 | Complete, with pens, correct pens and facets structured. |
| Créez un parfum | 19 | Complete targets. The answer table is in booklet p.22–23, which wasn't in the files. |
| Carte mystère | 3 | Placeholders. Their text is on the FACE side, which is missing. |
| Anosmie temporaire | 4 | Placeholders. Same reason. |

Quiz formats: 86 multiple choice, 23 true/false, 1 yes/no, 10 open (riddles such as “Je suis…” and “name this perfume”, judged by the table). Seven questions show a photo cropped from the card.

## File layout

```jsonc
{
  "schemaVersion": "1.0.0",
  "sourceLanguage": "fr",
  "languages": ["fr"],            // every language that has at least partial text
  "levels":      { "l1": { "order": 1, "points": 1, "name": { "fr": "Amateur" } }, ... },
  "categories":  { "history" | "palette" | "backstage" | "brands": { "order", "color", "name" } },
  "facets":      { "citrus": { "pen": 1, "bookletPage": 24, "pyramid": "top", "image": "media/booklet/facets/citrus.jpg",
                   "name", "title", "lead", "intro", "ingredients", "usage", "words", "footnote": {...} }, ... },   // the 12 scented pens = booklet p.24–35
  "booklet":     { "chapters": [ { "id": "smell", "pages": "8–9", "title": {...}, "text": {...},
                   "images": { "olfaction": { "src": "media/booklet/olfaction.png", "alt": {...} } } }, ... ] },   // booklet p.4–15
  "perfumeFamilies": { "fresh" | "floral" | "woody" | "gourmand" | "oriental": { "name" } },
  "cardTypes":   { "quiz" | "smell_challenge" | "create_perfume" | "mystery" | "anosmia": {...} },
  "flagDefinitions": { "<flag>": "what it means" },
  "items":       { "<id>": { ...one playable card or question... } }
}
```

### Localized text

Every human-readable field is a `LocalizedText` object: `{ "fr": "…", "es": "…", "de": "…" }`. A missing key or a `null` value means the text isn't available in that language yet. The app should fall back to `sourceLanguage`, or hide the item.

### Ids (stable, never reuse)

| Type | Pattern | Example |
|---|---|---|
| Quiz question | `quiz-<category>-<card##>-l<level>` | `quiz-history-01-l1` |
| Smell challenge | `smell-<##>` | `smell-13` |
| Create a perfume | `create-<family>-<sub-family>` | `create-oriental-floral` |
| Mystery / anosmia | `mystery-<##>`, `anosmia-<##>` | `anosmia-02` |

The card number `##` is the page order in the print PDF. One printed quiz card carries 3 questions, one per level, and they share `printedCard` (for example `quiz-history-01`). Ids are not language-specific. New content takes the next free number. A retired id is left unused rather than reassigned, so saved scores and translations stay valid.

### Common item fields

`id`, `type`, `status` (`playable` | `answer_only` | `missing`), `flags[]`, and `source` (`file`, `page`, `side`), which points back to the print file it came from.

### Quiz item

```jsonc
{
  "type": "quiz", "category": "history", "level": "l1", "printedCard": "quiz-history-01",
  "format": "multiple_choice" | "true_false" | "yes_no" | "open",
  "hint": null | { "fr": "S_A_ _M_R" },                    // optional clue shown under the question
  "question": { "fr": "…" },
  "choices": [ { "id": "a", "text": { "fr": "…" } }, ... ],   // true_false: "true"/"false", yes_no: "yes"/"no", open: null
  "correct": ["b"],                                         // list, because some cards accept two answers; null for open
  "answer": { "fr": "Ferdinand." },                         // the answer as printed
  "explanation": { "fr": "…" } ,                            // fun fact shown after answering
  "media": null | { "image": "<path or null>", "credit": "…", "note": "…" }
}
```

### Smell challenge item

`challengeKind`: `pick_pen` (choose among `pens`, the right ones are in `correctPens`), `identify_facet` (smell `pens` and name the facet), `identify_facet_random` (any pen), or `name_note` (name an ingredient of the pen's facet). `expectedFacets` lists the facet keys behind the right answer, so the app can check answers without the booklet. `bookletPages` keeps the printed-booklet references.

### Create-a-perfume item

`family` + `subFamily` is the target. The shared instructions (3 pens, 4 lines on the blotter) live once in `cardTypes.create_perfume.instructions` with a `{family}` placeholder. `expectedPens` is empty until the booklet's CRÉEZ UN PARFUM table is entered.

## Flags to review

The full list is in `flagDefinitions` in the JSON. The ones left:

- **content_missing (7)**: the mystery and anosmia card faces are needed.
- **answer_missing (19)**: the create-a-perfume answers are in the booklet, p.22–23.
- **needs_booklet**: these cards point to booklet pages. The app needs that content (facet pages, the DÉFIS/SOLUTIONS tables).
- **adapted_for_app (2)**: `quiz-palette-01-l2` (a printed list turned into 7 choices) and `quiz-palette-01-l3` (two jasmine photos: “which is which” became two choices).
- **manual_fix**, **source_typo**, **duplicate_text**: text kept as printed, see the item.

The old prototype ids `quiz-brands-proto-l1…l3` were replaced by `quiz-brands-01-l1…l3` (each new item has `replaces`).

## Adding things

- **A new language**: add its code to `languages` and fill in `"xx": "…"` next to each `fr` (levels, categories, facets, card types, items). Partial translations are fine, because the app falls back per field.
- **New questions**: add an item with a fresh id and `source.file` set to where it came from (or `"original"`).
- **A new card type or rule**: add it to `cardTypes` with its own item fields. Existing items aren't affected.
- **Schema changes**: bump `schemaVersion` (minor for new optional fields, major for renames).

## Re-running the extraction

All tools need `pdfplumber`.

1. `tools/extract_answer_sheets.py <out.json> [BACK folder]` reads the four answer sheets and splits each answer box into the bold answer and the light-font fun fact.
2. `tools/build_bank.py <raw.json> <bank.json>` builds the v1.0 bank from them (pink, blue and yellow decks).
3. `tools/merge_face_cards.py <FACE/QUESTIONS QUIZ folder> [bank.json] [BACK folder]` adds the questions and choices from the card fronts, the green deck from its answer sheet, and the card photos into `media/`. It checks that every answer letter points at the printed answer.

Day-to-day edits (new questions, fixes, translations) are easier in the back-office (`../admin/`).
