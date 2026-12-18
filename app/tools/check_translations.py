#!/usr/bin/env python3
"""Report what is not translated, per language, across the whole app.

    python3 app/tools/check_translations.py            report only
    python3 app/tools/check_translations.py --strict   exit with an error if anything is missing
    python3 app/tools/check_translations.py -v         also list every missing text

It reads the same files as the game (app.config.json): the question bank with
the translation files layered over it, the interface strings and the rule
files. For each language it counts the texts that would fall back to another
language on screen, grouped by area (quiz cards, facet pages, booklet
chapters, interface…). It also checks that translations keep the
{placeholders} of interface strings and the [[image:…]] / [[widget:…]] tags
of booklet texts, since a translation that drops them breaks the page.
"""
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

APP = Path(__file__).resolve().parent.parent
LANG_KEY = re.compile(r"^[a-z]{2,3}(-[A-Za-z0-9]+)?$")
TAGS = re.compile(r"\[\[(?:image|widget):[\w-]+\]\]")
PLACEHOLDER = re.compile(r"\{\w+\}")


def read(rel):
    return json.loads((APP / rel).read_text(encoding="utf-8"))


def is_localized(v):
    return isinstance(v, dict) and v and all(
        LANG_KEY.match(k) and (x is None or isinstance(x, str)) for k, x in v.items())


def merge(target, overlay, lang):
    """Same rules as MP.content.mergeOverlay in js/content.js."""
    for k, ov in overlay.items():
        if k.startswith("_"):
            continue
        tv = target.get(k)
        if isinstance(ov, str):
            if tv is None or is_localized(tv):
                target[k] = dict(tv or {}, **{lang: ov})
        elif isinstance(tv, list) and isinstance(ov, dict):
            for el_id, v in ov.items():
                el = next((e for e in tv if isinstance(e, dict) and e.get("id") == el_id), None)
                if el is not None:
                    merge(el, {"text": v} if isinstance(v, str) else v, lang)
        elif isinstance(ov, dict) and isinstance(tv, dict):
            merge(tv, ov, lang)


def area(path, bank):
    if path[0] == "items":
        return "cards: " + bank["items"][path[1]].get("type", "?")
    if path[0] == "booklet":
        return "booklet chapters"
    return {"facets": "facet pages"}.get(path[0], path[0])


def main():
    verbose = "-v" in sys.argv
    strict = "--strict" in sys.argv
    config = read("app.config.json")
    bank = read(config["content"]["bank"])
    for lang, rel in config["content"].get("translations", {}).items():
        if (APP / rel).exists():
            merge(bank, read(rel), lang)
    langs = [l["code"] for l in config["languages"]]
    source = bank.get("sourceLanguage", "fr")

    total = Counter()
    missing = defaultdict(Counter)
    details = defaultdict(list)
    problems = []

    def walk(v, path):
        if is_localized(v):
            src = v.get(source)
            if not src:
                return
            a = area(path, bank)
            total[a] += 1
            for l in langs:
                t = v.get(l)
                where = ".".join(path)
                if not t:
                    missing[l][a] += 1
                    details[l].append(where)
                elif sorted(TAGS.findall(t)) != sorted(TAGS.findall(src)):
                    problems.append(f"{l}: {where}: the [[image/widget]] tags differ from the {source} text")
            return
        if isinstance(v, dict):
            for k, x in v.items():
                walk(x, path + [k])
        elif isinstance(v, list):
            for i, x in enumerate(v):
                walk(x, path + [str(x.get("id", i)) if isinstance(x, dict) else str(i)])

    walk(bank, [])

    # Interface strings
    ui = {l["code"]: read(l["ui"]) for l in config["languages"]}
    ref = ui.get(config.get("uiFallbackLanguage", "en"), {})
    keys = [k for k in ref if not k.startswith("_")]
    total["interface"] = len(keys)
    for l in langs:
        for k in keys:
            t = ui[l].get(k)
            if not t:
                missing[l]["interface"] += 1
                details[l].append("ui." + k)
            elif sorted(PLACEHOLDER.findall(t)) != sorted(PLACEHOLDER.findall(ref[k])):
                problems.append(f"{l}: ui.{k}: placeholders {PLACEHOLDER.findall(t)} instead of {PLACEHOLDER.findall(ref[k])}")

    # Game modes
    for rel in config["rules"]:
        rule = read(rel)
        for field in ("name", "description"):
            v = rule.get(field)
            if is_localized(v):
                total["game modes"] += 1
                for l in langs:
                    if not v.get(l):
                        missing[l]["game modes"] += 1
                        details[l].append(f"{rel}: {field}")

    areas = sorted(total)
    width = max(len(a) for a in areas) + 2
    print("Texts missing per language (they fall back to another language on screen)\n")
    print("area".ljust(width) + "texts".rjust(7) + "".join(l.rjust(6) for l in langs))
    for a in areas:
        print(a.ljust(width) + str(total[a]).rjust(7) + "".join(str(missing[l][a] or "·").rjust(6) for l in langs))
    gaps = sum(sum(c.values()) for c in missing.values())
    print()
    if verbose:
        for l in langs:
            for d in details[l]:
                print(f"  missing {l}: {d}")
    for p in problems:
        print("  problem " + p)
    print(f"{gaps} missing texts, {len(problems)} problems.")
    return 1 if strict and (gaps or problems) else 0


if __name__ == "__main__":
    sys.exit(main())
