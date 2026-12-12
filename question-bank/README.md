# Master Parfums question bank

`question-bank.json` holds every card from the French print files (31/07/2019) in one structured file that the web app can read. Each piece of text is a per-language object, so a new language is added by filling in a new key next to `fr`. The code does not change.

## What is in it (v1.0.0)

| Card type | Items | State |
|---|---|---|
| Quiz, 3 categories × 10 cards × 3 levels | 90 | Answers and explanations from the BACK answer sheets. Only 9 have their question text (taken from the prototype). The other 81 are `answer_only` until the FACE PDFs arrive. |
| Quiz, "Marques, parfums, astuces" | 3 | From the prototype only. This category had no answer sheet in the files. |
| À vos nez ! smell challenges | 21 | Complete, with pens, correct pens and facets structured. |
| Créez un parfum | 19 | Complete targets. The answer table is in booklet p.22–23, which wasn't in the files. |
| Carte mystère | 3 | Placeholders. Their text is on the FACE side, which is missing. |
| Anosmie temporaire | 4 | Placeholders. Same reason. |

## File layout

```jsonc
{
  "schemaVersion": "1.0.0",
  "sourceLanguage": "fr",
  "languages": ["fr"],            // every language that has at least partial text
  "levels":      { "l1": { "order": 1, "points": 1, "name": { "fr": "Amateur" } }, ... },
  "categories":  { "history" | "palette" | "backstage" | "brands": { "order", "color", "name" } },
  "facets":      { "citrus": { "pen": 1, "name": {...} }, ... },   // the 12 scented pens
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
  "format": "multiple_choice" | "true_false" | null,
  "question": { "fr": "…" },
  "choices": [ { "id": "a", "text": { "fr": "…" } }, ... ],   // true_false uses ids "true"/"false"
  "correct": ["b"],                                         // list, because some cards accept two answers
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

The full list is in `flagDefinitions` in the JSON. These need someone to act:

- **question_missing (81)**: the FACE PDFs are needed (`FACE/QUESTIONS QUIZ`).
- **content_missing (7)**: the mystery and anosmia card faces are needed.
- **answer_missing (19)**: the create-a-perfume answers are in the booklet, p.22–23.
- **needs_booklet (39)**: these cards point to booklet pages. The app needs that content (facet pages, the DÉFIS/SOLUTIONS tables).
- **format_unknown (9)**: the answer has no a/b/c letter, so the question may be open-ended. Confirm on the FACE side.
- **question_from_prototype (12)**: question text comes from the HTML prototype. Check it against the printed card.
- **manual_fix (3)**: the text was reassembled by hand from the layout (CO₂ subscript, "XIXème" superscript, the two-answer jasmine card). The wording is unchanged.
- **source_typo (2)**: "de ses 3 facettes" (smell-03) and "Commumément" (quiz-palette-05-l2) are kept as printed.
- **needs_image (1)**: `quiz-palette-01-l1` needs the lavender field photo (© Albert Vieille SAS).
- **duplicate_text (1)**: smell-05 repeats smell-02 word for word, as in the print deck.
- **card_number_provisional (3)**: the "brands" prototype questions. Their card number is unknown.

The page colours for "backstage" (yellow) and "brands" (green) come from the prototype. Only pink and blue were confirmed by the file names.

## Adding things

- **A new language**: add its code to `languages` and fill in `"xx": "…"` next to each `fr` (levels, categories, facets, card types, items). Partial translations are fine, because the app falls back per field.
- **New questions**: add an item with a fresh id and `source.file` set to where it came from (or `"original"`).
- **A new card type or rule**: add it to `cardTypes` with its own item fields. Existing items aren't affected.
- **Schema changes**: bump `schemaVersion` (minor for new optional fields, major for renames).

## Re-running the extraction

`tools/extract_answer_sheets.py <out.json>` reads the quiz answer PDFs and splits each answer box into the bold answer and the light-font explanation. `tools/build_bank.py <raw.json> <bank.json>` builds the bank. Both need `pdfplumber`. Once the FACE PDFs arrive, a third step will fill in `question` and `choices` and clear `question_missing`.
