# Master Parfums · pass and play web app (v0.2.0)

One phone, several players or teams, passed around the table. Plain HTML, CSS and JavaScript: no framework, no build step, no server code.

## Try it

- **Quickest:** open `dist/master-parfums.html` in any browser (phone or computer). It is a single file with everything inside and works offline.
- **From the folder:** serve the whole project folder over http (the app reads `../question-bank/`), for example `python3 -m http.server` at the project root, then open `http://localhost:8000/app/`. Opening `index.html` directly from disk will not work, because browsers block reading JSON files from `file://`.
- Languages: French, English, Spanish, Italian, German. Add `?lang=it` (or `fr`, `en`, `es`, `de`) to the URL to force one. Otherwise the app uses the language saved on the phone, then the browser's language.

## What a game looks like

1. **Setup:** first the game mode (compact tiles, ⓘ for the full rules), then the names of players or teams (1 to 12, with a level each in Classic), then the "I have the Deluxe box" switch. The start button stays pinned at the bottom and recaps the choices. The home screen offers **Play again** with the last mode and players in one tap.
2. **Hand-off:** nobody reads their own card. The player before in the order holds the phone: "Léo, read the question to Ana". Léo reads the question and the choices out loud and taps Ana's answer. Then Ana takes the phone and reads for the next player. Nothing from the previous turn is visible until the reader taps "Let's go, Ana!".
3. **Card:** depending on the mode, the category is drawn at random (Master Parfums, Classic, Sprint) or chosen on the board (Discovery).
4. **Level:** Amateur +1, Connoisseur +2, Expert +3 (the prototype's moods: "Même pas peur !", "Je gère !", "Chiche ?"). In Classic each player picks their level once, on the setup screen.
5. **Card** with a timer. The player taps a choice (and can change their mind), then **Validate**. The result says right or wrong, marks the right answer and shows the “Did you know?” fact from the printed answer card. Open questions (riddles such as “Je suis…”, or “name this perfume”) are answered out loud: **Show the answer**, then the table taps Right or Wrong.
6. **End:** ranking, winner, play again with the same players.

The game is saved on the phone after every step, so closing the browser or a phone call does not lose it ("Resume game" on the home screen).

## Folder layout

```
app/
  index.html               page shell, loads the scripts in order
  app.config.json          the one place that lists every file and option (see below)
  css/app.css              all styling
  js/util.js               escaping and click binding
  js/sound.js              sound effects and vibrations, made in the browser (no audio files)
  js/engine.js             game rules as a pure reducer: (state, action) → state. No DOM.
  js/cardtypes.js          how each card type is displayed and checked
  js/content.js            loads the bank, merges translations, picks the text language
  js/booklet.js            renders booklet texts (paragraphs, headings, lists, tables, pictures)
  js/ui.js                 screens, timer, saving
  i18n/<lang>.json         interface strings (buttons, titles) per language
  content/translations/<lang>.json   card text per language, layered over the question bank
  rules/<mode>.json        one file per game mode
  assets/                  logos and background from the prototype
  tools/build_standalone.py  builds dist/master-parfums.html and dist/back-office.html
  tools/check_translations.py  reports untranslated texts per language
  dist/master-parfums.html  single-file build of the game
  dist/back-office.html    single-file build of the back-office (../admin/)
```

Card content is **not** copied into the app. It comes from `../question-bank/question-bank.json` (see its README for the schema). Only cards with `status: "playable"` are dealt.

## Sounds

Sounds play only where they mean something, as in Duolingo: a bright chime for a right answer (a longer one from three right answers in a row), soft drops of perfume when a right answer fills a third of a bottle (higher as the bottle fills), a cork pop and a shimmer when a bottle is full, a soft low "bwomp" for a wrong answer, a tick for each of the last 5 seconds of a timed card and three falling notes when time runs out, and a fanfare with confetti for the winner. Taps and menus stay silent. On Android phones these moments also vibrate.

- The 🔊 button at the top turns sound (and vibration) on or off. The choice is saved on the phone.
- There are no audio files: `js/sound.js` plays short notes with the Web Audio API, so it works offline and in the single-file build.
- To tune or add a sound, edit the `SOUNDS` list at the top of `js/sound.js` (notes, length, volume). Which game moment plays which sound is decided in one function, `soundFor` in `js/ui.js`.
- An iPhone in silent mode stays silent.

## How to add things

The easiest way is the back-office (`../admin/`, see its README): it edits questions, answers and translations and exports the files below. By hand, all of these are data changes. No JavaScript changes. After any of them, run `python3 app/tools/build_standalone.py` to refresh the single-file version.

### A new language (for example German)

1. Copy `i18n/en.json` to `i18n/de.json` and translate the values (keep the keys).
2. Copy `content/translations/en.json` to `content/translations/de.json` and translate the values. Partial files are fine: anything missing falls back to English, then French, and shows a small "EN"/"FR" badge. The setup screen tells players how many cards are translated and lets them play only those.
3. In `app.config.json`, add `{ "code": "de", "label": "Deutsch", "ui": "i18n/de.json" }` to `languages` and `"de": "content/translations/de.json"` to `content.translations`.
4. Add a `"de"` entry to `name` and `description` in each `rules/*.json`.

A translation file mirrors the bank but holds plain strings. Quiz choices are keyed by their id:

```json
{ "items": { "quiz-history-01-l1": {
    "question": "…", "choices": { "a": "…", "b": "…", "c": "…" },
    "answer": "…", "explanation": "…" } } }
```

Translators never touch the bank, ids or answers, so a translation cannot break which answer is right. The translations can also be written straight into the bank as `"de": "…"` keys; both ways work.

### Checking translations

`python3 app/tools/check_translations.py` lists, per language and per area (quiz cards, facet pages, booklet chapters, interface, game modes…), how many texts would fall back to another language on screen. Add `-v` to list each one, `--strict` to exit with an error when anything is missing (for a CI step). It also flags translations that lost a `{placeholder}` or an `[[image:…]]` / `[[widget:…]]` tag. Run it after adding a language or new content.

### New questions

Add items to `question-bank/question-bank.json` following its README (or use the back-office). They are dealt as soon as `status` is `"playable"` and they have a question plus either choices and `correct`, or `format: "open"` and an `answer`. Quiz formats: `multiple_choice` (2 or more choices; several may be correct), `true_false`, `yes_no`, `open`. An optional `hint` is shown under the question.

### A new game mode

Copy a file in `rules/`, give it a new `id`, and list it in `app.config.json → rules`. The fields:

| Field | Values |
|---|---|
| `players.min` / `max` | number of players or teams |
| `players.shuffleOrder` | random order of play |
| `turn.category` | `"choose"` or `"random"` |
| `turn.randomFrom` | with a random category: `"goal"` draws only the 4 quiz categories, `"all"` also the Deluxe cards |
| `turn.preferOpen` | with a random category: never draw a category the player has already completed |
| `turn.level` | `"choose"`, `"random"`, or `"perPlayer"` (each player picks a level on the setup screen and keeps it) |
| `turn.extraTurnOnCorrect`, `maxExtraTurns` | play again after a right answer, up to N times in a row |
| `timer` | `null` (no timer), a number of seconds, or per level / card type: `{ "l1": 30, "smell_challenge": 60, "default": 45 }` |
| `scoring.pointsByLevel` | `"fromContent"` (bank: 1/2/3) or `{ "l1": 1, "l2": 3, "l3": 5 }` |
| `scoring.cardTypePoints` | points for Deluxe cards |
| `scoring.wrong`, `scoring.timeout` | points for a wrong answer or a timeout (can be negative; scores never go below 0) |
| `scoring.capPerTile` | maximum points per gauge; a full gauge is closed for that player |
| `deck.whenEmpty` | `"reshuffle"` to deal cards again once all have been played |
| `end` | `{ "type": "rounds", "rounds": 5 }`, `{ "type": "allLevels" }` (a right answer in every category at every level), `{ "type": "allCategoriesReach", "target": 10 }`, `{ "type": "totalReaches", "target": 30 }` or `{ "type": "none" }` |
| `end.adjustable` | with `rounds`: `{ "min": 1, "max": 20 }` lets players change the number of rounds on the setup screen. `end.label: "question"` says "Question 2 of 3" instead of "Round 2 of 3" |
| `short` | the few words on the mode's tile on the setup screen, per language; `{n}` is replaced by the number of rounds or the target. The full `description` opens with the ⓘ button |
| `backdrop` | which part of the smoke image (`assets/smoke.jpg`) shows behind this mode: `{ "x": 0.46 }` (0 = left edge, 1 = right edge), optional `"y"` and `"zoom"` (1 = image as tall as the screen). Without it, the whole image drifts by as on the home screen |
| `goal` | the goal line shown under the mode, per language; `{n}` is replaced by the number of rounds or the target |
| `gauge` | the bottle gauge, one bottle per category in its colour: `"levels"` (bottom third Amateur, middle Connoisseur, top Expert, each filled by a first right answer at that level), `"rings"` (each right answer fills the next third from the bottom, up to `capPerTile`), or leave it out |
| `showScores` | `false` hides all scores (Discovery mode) |

Modes shipped:

- **Master Parfums**: random category, the player chooses the level (1, 2 or 3 points). The first to answer right in each of the 4 categories at each of the 3 levels (4 full bottles) wins. Points rank the players if the game is ended early. 30 s.
- **Classic**: each player picks a level at the start, so players of different ages and levels play together. Random category, the question at the player's level, no extra turn on a right answer. The first with 3 right answers in each of the 4 categories wins. 30 s.
- **Sprint**: random category (and Deluxe cards), the player chooses the level each time (1, 2 or 3 points). Ends once everyone has answered 3 questions (1 to 20, set on the setup screen). Highest score wins. 15 s.
- **Discovery**: no timer, no score, choose the category, end when you like.

Every mode with a score shows each player's **4 bottles** (the Master Parfums logo, one per category colour). They start pale and fill one third at a time: on the hand-off screen, when a card is drawn, after a right answer (the new third pours in), and in the scores. The mask is `assets/bottle.png`, made from the logo without its centre label.

### A new card type

Register it in a new script with `MP.cardTypes.register({ id, isPlayable, isTranslated, render, renderResult })` (see `js/cardtypes.js`), load the script in `index.html`, and add the type to `app.config.json → decks`. The engine does not change. The mystery and temporary anosmia cards will go here once their card faces arrive.

## Current content limits

- **120 quiz questions are playable**: 4 categories × 10 printed cards × 3 levels, with the questions from the card fronts and the answers and fun facts from the answer cards.
- The English, Spanish, Italian and German texts (cards and interface) are **machine drafts** and need a native speaker's review before release. The back-office is the place to do it.
- Deluxe: 15 of the 21 smell challenges are checked by the app (pick the right pen). The other 6 are judged by the table. **Create a perfume** guides the player line by line: the pens ticked on the family's row of the booklet table (p.22–23, `tablePens` on each card, `dominantPen` on each family) are sorted into top (pens 1–4), heart (5–8) and base (9–12) notes; the player picks one per line and a blotter fills in. The table still judges the result. The full table is in the booklet chapter “Créez un parfum !”. Some cards still say "see booklet p.xx". The mystery and temporary anosmia cards are still missing their card faces.
- **The booklet** (home → “Le livret”): the first chapters of the printed booklet (foreword, the 5th sense, the sense of smell, perfume through the ages, how a perfume is built, the olfactory pyramid, pages 4–15) and **the 12 facets**, one page per pen (booklet pages 24–35) with its photo, pyramid level, ingredients, use and words to describe it. Each page has its own address (`#/booklet/smell`, `#/facets/citrus`), so the phone's Back button works. Texts are in the bank (`booklet.chapters`, `facets`) in French, with English, Spanish, Italian and German translations (machine drafts, editable in the back-office tabs “Facets (pens)” and “Booklet chapters”). Words on a diagram are not part of the picture: they are `labels` of the image (position in % plus a translated text), drawn over it by the app, so the olfaction diagram reads in every language. Pictures are in `question-bank/media/booklet/`. Chapter texts use a small markup described in `js/booklet.js`.
- Card photos are cropped from the print files into `question-bank/media/`.

## Later

The engine state is plain JSON and every move is an action, so a "one phone per player" mode can be added by syncing actions between phones through a small server, without rewriting the rules.
