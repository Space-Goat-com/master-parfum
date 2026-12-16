#!/usr/bin/env python3
"""Merge the quiz card fronts (FACE PDFs) into the question bank.

    python3 question-bank/tools/merge_face_cards.py <folder with the 4 FACE PDFs> [bank.json] [BACK folder]

Each FACE page is one printed card with three questions stacked top to
bottom: Amateur (l1), Connaisseur (l2), Expert (l3). Page N of the FACE file
matches page N of the BACK answer sheet, so the question lands on the item
`quiz-<category>-<NN>-l<level>` that already holds its answer.

What the script does, per question:
  * fills `question` and `choices` from the card text (a./b./c. lines,
    "Vrai ou Faux", "Oui ou Non", or an open "Je suis…" riddle),
  * checks that the letter in `correct` matches the printed answer,
  * crops the card photo into question-bank/media/ when the question has one,
  * clears `question_missing` / `question_from_prototype` / `format_unknown`
    and marks the item playable.

The green deck ("Marques, parfums, astuces") gets its answers and fun facts
from its answer sheet, BACK/JO_FRA_CARTES_VERT_BACK.pdf (read with
extract_answer_sheets.py). The BACK folder defaults to ../../BACK next to the
FACE folder; pass it as a third argument otherwise.

Running it twice gives the same result. Translations are not touched.
"""
import json
import re
import sys
import unicodedata
from pathlib import Path

import pdfplumber

sys.path.insert(0, str(Path(__file__).resolve().parent))
from extract_answer_sheets import read_sheet  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
FILES = {
    "history": "JO_FRA_CARTES_ROSE_FACE.pdf",
    "palette": "JO_FRA_CARTES_BLEU_FACE.pdf",
    "backstage": "JO_FRA_CARTES_JAUNE_FACE.pdf",
    "brands": "JO_FRA_CARTES_VERT_FACE.pdf",
}
PRINT_COLORS = {"history": "rose", "palette": "bleu", "backstage": "jaune", "brands": "vert"}
# Vertical bands of the three questions on a 212 x 382 pt card.
BANDS = [(85, 165), (165, 245), (245, 328)]
TEXT_X0 = 45

# Photos printed on the card: crop box in PDF points (x0, top, x1, bottom).
IMAGES = {
    "quiz-palette-01-l3": (122, 246, 183, 324),
    "quiz-palette-02-l2": (122, 169, 183, 245),
    "quiz-palette-03-l1": (122.5, 90.5, 182.5, 165),
    "quiz-palette-05-l2": (122, 169, 183, 245),
    "quiz-backstage-02-l3": (125, 247, 183, 323),
    "quiz-brands-03-l2": (131, 170, 183, 245),
}
CREDITS = {
    "quiz-palette-01-l3": "© Mon parfum c’est moi",
    "quiz-palette-02-l2": "© Albert Vieille SAS",
    "quiz-palette-03-l1": "© Albert Vieille SAS",
    "quiz-palette-05-l2": "© Albert Vieille SAS",
    "quiz-backstage-02-l3": "© Capua 1880",
    "quiz-brands-03-l2": None,
}

# Cards whose layout the text parser can't read on its own (text wrapped
# around photos, subscripts, lists without letters). Wording as printed.
MANUAL = {
    "quiz-palette-01-l1": {"question": "C’est un champ de :", "choices": ["Lavande", "Jasmin", "Narcisses"]},
    # Printed as a list without letters: the app turns it into a multiple choice.
    "quiz-palette-01-l2": {
        "question": "Quelle matière première ne fait pas partie de la facette olfactive aromatique ?",
        "choices": ["Lavande", "Sauge sclarée", "Menthe", "Safran", "Romarin", "Thym", "Laurier"],
        "correct": ["d"], "flag": "adapted_for_app"},
    # Two photos a. and b.: the app asks which order is right.
    "quiz-palette-01-l3": {
        "question": "De ces deux types de jasmin, lequel est le jasmin Sambac, lequel est le jasmin Grandiflorum ?",
        "choices": ["a. Grandiflorum, b. Sambac", "a. Sambac, b. Grandiflorum"],
        "correct": ["a"], "answer": "a. Jasmin Grandiflorum (France, Égypte, Inde), b. Jasmin Sambac (Chine, Inde).",
        "flag": "adapted_for_app", "drop_flags": ["multiple_correct"]},
    "quiz-palette-02-l2": {"question": "Qu’est-ce donc ?", "hint": "INDICE : Utilisée en parfumerie et en cuisine.",
                           "format": "open"},
    "quiz-palette-03-l1": {"question": "Quelle est cette herbe aromatique ?",
                           "choices": ["De la menthe", "De la sauge sclarée", "Du patchouli"]},
    "quiz-palette-05-l2": {"question": "Qu’est-ce donc ?", "choices": ["Du gingembre", "Un rhizome d’iris", "Du patchouli"]},
    "quiz-backstage-01-l3": {"question": "Qu’obtient-on avec une extraction au CO₂ ?",
                             "choices": ["Une essence", "Une absolue", "Un extrait"]},
    "quiz-backstage-02-l3": {"question": "Comment s’appelle cette technique d’extraction des agrumes ?",
                             "choices": ["Le headspace®", "L’expression", "L’enfleurage"]},
    "quiz-brands-03-l2": {"question": "Citer le nom de ce parfum de Guerlain.", "hint": "S_A_ _M_R", "format": "open"},
}

def clean(s):
    s = unicodedata.normalize("NFC", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def join_lines(lines):
    """Join wrapped lines, removing the hyphen of words split across lines."""
    out = ""
    for ln in lines:
        ln = ln.strip()
        if not out:
            out = ln
        elif out.endswith("-") and ln[:1].islower():
            out = out[:-1] + ln
        else:
            out += " " + ln
    return clean(out)


def strip_dot(s):
    return re.sub(r"\.$", "", s.strip())


def parse(text):
    """Return (question, format, choices, hint) from the text of one band."""
    lines = [l for l in text.splitlines() if l.strip() and not l.startswith("©")]
    q, choices, cur = [], [], None
    fmt = "multiple_choice"
    for ln in lines:
        m = re.match(r"^([abc])\.\s*(.*)$", ln)
        if m:
            cur = [m.group(2)]
            choices.append(cur)
        elif ln.strip() == "Vrai ou Faux":
            fmt = "true_false"
        elif ln.strip() == "Oui ou Non":
            fmt = "yes_no"
        elif cur is not None:
            cur.append(ln)
        else:
            q.append(ln)
    question = join_lines(q)
    if fmt == "multiple_choice" and not choices:
        fmt = "open"
    return question, fmt, [strip_dot(join_lines(c)) for c in choices]


def norm(s):
    s = unicodedata.normalize("NFKD", s.lower())
    s = "".join(c for c in s if not unicodedata.combining(c))
    s = re.sub(r"^(le|la|les|l’|l'|un|une|des|du|de|d’|au|a|en)\s*", "", s)
    return re.sub(r"[^a-z0-9]", "", s)


def L(s):
    return {"fr": s}


def main():
    src = Path(sys.argv[1])
    bank_path = Path(sys.argv[2]) if len(sys.argv) > 2 else ROOT / "question-bank.json"
    back = Path(sys.argv[3]) if len(sys.argv) > 3 else src.parent.parent / "BACK"
    green = read_sheet(str(back / "JO_FRA_CARTES_VERT_BACK.pdf"), "brands", "BACK/JO_FRA_CARTES_VERT_BACK.pdf")
    bank = json.loads(bank_path.read_text(encoding="utf-8"))
    items = bank["items"]
    media_dir = bank_path.parent / "media"
    media_dir.mkdir(exist_ok=True)
    problems = []

    bank["flagDefinitions"].update({
        "adapted_for_app": "The printed card was reshaped to be playable on screen (for example a list turned into choices). Same content.",
    })
    for k, color in PRINT_COLORS.items():
        bank["categories"][k]["printColor"] = color
    bank["generatedFrom"] = "French print files, 31/07/2019 (BACK answer sheets and FACE quiz cards)"

    for cat, fname in FILES.items():
        pdf = pdfplumber.open(src / fname)
        for page_no, page in enumerate(pdf.pages, 1):
            for lvl, (top, bottom) in enumerate(BANDS, 1):
                iid = f"quiz-{cat}-{page_no:02d}-l{lvl}"
                text = page.crop((TEXT_X0, top, page.width, bottom)).extract_text() or ""
                question, fmt, choices = parse(text)
                hint = None
                man = MANUAL.get(iid, {})
                question = man.get("question", question)
                choices = man.get("choices", choices)
                fmt = man.get("format", "multiple_choice" if "choices" in man else fmt)
                hint = man.get("hint")

                item = items.get(iid)
                if cat == "brands":
                    sheet = green[f"brands|{page_no}|{lvl}"]
                    bold, fact = sheet["bold"].strip(), sheet["regular"].strip()
                    m = re.match(r"^([abc])\.\s+(.*)$", bold)
                    tf = {"Vrai.": "true", "Faux.": "false", "Oui.": "yes", "Non.": "no"}
                    if bold in tf:
                        correct, ans = tf[bold], bold
                    elif m:
                        correct, ans = m.group(1), m.group(2)
                    else:
                        correct, ans = None, bold
                    old = items.get(f"quiz-brands-proto-l{lvl}") if page_no == 1 else None
                    item = item or {
                        "id": iid, "type": "quiz", "category": cat, "level": f"l{lvl}",
                        "printedCard": f"quiz-{cat}-{page_no:02d}", "media": None, "flags": [],
                        "explanation": L(None), "answer": L(None)}
                    item["source"] = {"file": sheet["file"], "page": page_no, "side": "back"}
                    item["answer"] = L(ans)
                    item["explanation"] = L(fact or None)
                    item["correct"] = [correct] if correct else None
                    if old:
                        item["replaces"] = old["id"]
                if item is None:
                    problems.append(f"{iid}: no answer in the bank")
                    continue

                flags = [f for f in item.get("flags", []) if f not in
                         ("question_missing", "question_from_prototype", "format_unknown", "card_number_provisional", "answer_unverified")
                         and f not in man.get("drop_flags", [])]
                if man.get("flag") and man["flag"] not in flags:
                    flags.append(man["flag"])
                if iid in ("quiz-backstage-01-l3",) and "manual_fix" not in flags:
                    flags.append("manual_fix")

                item["question"] = L(question)
                item["format"] = fmt
                item["hint"] = L(hint) if hint else None
                if fmt == "true_false":
                    item["choices"] = [{"id": "true", "text": L("Vrai")}, {"id": "false", "text": L("Faux")}]
                elif fmt == "yes_no":
                    item["choices"] = [{"id": "yes", "text": L("Oui")}, {"id": "no", "text": L("Non")}]
                elif fmt == "open":
                    item["choices"] = None
                    item["correct"] = None
                else:
                    item["choices"] = [{"id": "abcdefg"[i], "text": L(c)} for i, c in enumerate(choices)]
                if "correct" in man:
                    item["correct"] = man["correct"]
                if "answer" in man:
                    item["answer"] = L(man["answer"])

                # The letter must point at the printed answer.
                if fmt == "multiple_choice" and "correct" not in man:
                    ans = strip_dot(item["answer"]["fr"] or "")
                    hits = [c["id"] for c in item["choices"] if norm(c["text"]["fr"]) and
                            (norm(ans).startswith(norm(c["text"]["fr"])) or norm(c["text"]["fr"]).startswith(norm(ans)))]
                    if item.get("correct") and hits and item["correct"] != hits[:1]:
                        problems.append(f"{iid}: correct={item['correct']} but answer matches {hits}")
                    if not item.get("correct"):
                        if hits:
                            item["correct"] = hits[:1]
                        else:
                            problems.append(f"{iid}: can't find the answer “{ans}” among the choices")
                if fmt in ("true_false", "yes_no") and not item.get("correct"):
                    problems.append(f"{iid}: true/false without answer")

                if iid in IMAGES:
                    rel = f"media/{iid}.jpg"
                    img = page.crop(IMAGES[iid]).to_image(resolution=300)
                    img.original.convert("RGB").save(bank_path.parent / rel, quality=85)
                    item["media"] = {"image": rel, "credit": CREDITS[iid], "note": None}
                    flags = [f for f in flags if f != "needs_image"]
                if iid == "quiz-palette-01-l1":
                    item["media"]["image"] = "media/quiz-palette-01-l1.png"
                    flags = [f for f in flags if f != "needs_image"]

                item["flags"] = flags
                item["source"]["face"] = {"file": f"FACE/QUESTIONS QUIZ/{fname}", "page": page_no}
                item["status"] = "playable"
                items[iid] = item

    for lvl in (1, 2, 3):
        items.pop(f"quiz-brands-proto-l{lvl}", None)

    # Keep a stable order: quiz by category/card/level, then the other types.
    cat_order = {k: v["order"] for k, v in bank["categories"].items()}
    def key(it):
        if it["type"] == "quiz":
            return (0, cat_order.get(it["category"], 9), it["id"])
        return (1, it["type"], it["id"])
    bank["items"] = {it["id"]: it for it in sorted(items.values(), key=key)}
    bank["schemaVersion"] = "1.1.0"

    bank_path.write_text(json.dumps(bank, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    quiz = [i for i in bank["items"].values() if i["type"] == "quiz"]
    print(f"{len(quiz)} quiz items, {sum(i['status'] == 'playable' for i in quiz)} playable")
    for p in problems:
        print("CHECK:", p)


if __name__ == "__main__":
    main()
