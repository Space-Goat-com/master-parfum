#!/usr/bin/env python3
"""Build single-file versions of the game and of the back-office.

    dist/master-parfums.html   the game
    dist/back-office.html     the content editor (admin/), with the same data built in


The normal app reads its JSON files over http. This script packs every file
listed in app.config.json (question bank, translations, UI strings, rules),
the media the cards point to, the stylesheet, the scripts and the images into
one HTML file. The result opens straight from disk, can be emailed or
uploaded anywhere, and works offline.

Run it again after any content, language or rule change:
    python3 app/tools/build_standalone.py
"""
import base64
import json
import mimetypes
import re
import sys
from pathlib import Path

APP = Path(__file__).resolve().parent.parent
OUT = APP / "dist" / "master-parfums.html"
ADMIN = APP.parent / "admin"
ADMIN_OUT = APP / "dist" / "back-office.html"


def data_uri(path: Path) -> str:
    mime = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    return f"data:{mime};base64," + base64.b64encode(path.read_bytes()).decode()


def read_json(rel: str):
    return json.loads((APP / rel).read_text(encoding="utf-8"))


def main() -> int:
    config_rel = "app.config.json"
    config = read_json(config_rel)
    files = {config_rel: config}
    c = config["content"]
    files[c["bank"]] = bank = read_json(c["bank"])
    for rel in c.get("translations", {}).values():
        if (APP / rel).exists():
            files[rel] = read_json(rel)
    for lang in config["languages"]:
        if (APP / lang["ui"]).exists():
            files[lang["ui"]] = read_json(lang["ui"])
    for rel in config["rules"]:
        files[rel] = read_json(rel)

    media = {}
    images = [(item.get("media") or {}).get("image") for item in bank["items"].values()]
    images += [f.get("image") for f in bank.get("facets", {}).values()]
    for ch in (bank.get("booklet") or {}).get("chapters", []):
        images += [im.get("src") for im in (ch.get("images") or {}).values()]
    for img in images:
        if img:
            key = c["mediaBase"] + img
            src = APP / key
            if src.exists():
                media[key] = data_uri(src)
            else:
                print(f"warning: missing media {key}", file=sys.stderr)

    html = (APP / "index.html").read_text(encoding="utf-8")
    css = (APP / "css" / "app.css").read_text(encoding="utf-8")
    css = re.sub(r"url\(\.\./(assets/[^)]+)\)", lambda m: f"url({data_uri(APP / m.group(1))})", css)
    html = html.replace('<link rel="stylesheet" href="css/app.css">', "<style>\n" + css + "\n</style>")

    bundle = json.dumps({"files": files, "media": media}, ensure_ascii=False).replace("</", "<\\/")
    scripts = re.findall(r'<script src="(js/[^"]+)"></script>', html)
    js = "\n".join((APP / s).read_text(encoding="utf-8") for s in scripts)
    # Asset paths used inside the scripts (logos in the header and footer).
    js = re.sub(r"assets/[\w.-]+\.(?:png|jpg|svg)", lambda m: data_uri(APP / m.group(0)), js)
    for s in scripts:
        html = html.replace(f'<script src="{s}"></script>\n', "")
        html = html.replace(f'<script src="{s}"></script>', "")
    html = html.replace("<script>MP.app.start(", "<script>window.MP_BUNDLE = " + bundle + ";</script>\n<script>\n" +
                        js.replace("</script", "<\\/script") + "\n</script>\n<script>MP.app.start(")

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(html, encoding="utf-8")
    print(f"wrote {OUT.relative_to(APP.parent)} ({OUT.stat().st_size // 1024} KB, {len(files)} data files, {len(media)} media)")

    # Back-office: same data; its "Preview in game" opens the game file next to it.
    if (ADMIN / "index.html").exists():
        page = (ADMIN / "index.html").read_text(encoding="utf-8")
        page = page.replace('<link rel="stylesheet" href="admin.css">',
                            "<style>\n" + (ADMIN / "admin.css").read_text(encoding="utf-8") + "\n</style>")
        admin_js = ((APP / "js" / "content.js").read_text(encoding="utf-8") + "\n" +
                    (ADMIN / "admin.js").read_text(encoding="utf-8")).replace("</script", "<\\/script")
        page = page.replace('<script src="../app/js/content.js"></script>\n', "")
        page = page.replace('<script src="admin.js"></script>',
                            "<script>window.MP_ADMIN_BUNDLE = " + bundle + ";</script>\n<script>\n" + admin_js + "\n</script>")
        page = page.replace("previewUrl: '../app/index.html?preview=1'", "previewUrl: 'master-parfums.html?preview=1'")
        ADMIN_OUT.write_text(page, encoding="utf-8")
        print(f"wrote {ADMIN_OUT.relative_to(APP.parent)} ({ADMIN_OUT.stat().st_size // 1024} KB)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
