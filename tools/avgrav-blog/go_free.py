#!/usr/bin/env python3
"""Switch the website's AvGrav wording from "$0.99" to the free app.

AvGrav 1.2 is the first free version, with one purchase (AvGrav Pro,
$4.99). Run this once, only after the App Store itself shows AvGrav as
free and 1.2 is out; before that it would be untrue.

    python3 tools/avgrav-blog/go_free.py         # says what would change
    python3 tools/avgrav-blog/go_free.py --go    # changes it

Refuses to write anything if a "$0.99" it doesn't know would be left.
The "AvGrav Is Now $0.99" post keeps its title (it was true that day) and
gets a line on top. Afterwards: refresh images/screenshots/avgrav/ and
images/avgrav-icon.png from the AvGrav repo, and read the README's
feature list once more.
"""
import glob, os, re, sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
NEWS = "avgrav-blog/avgrav-now-99-cents.html"
NEWS_LINE = "<p><strong>Update:</strong> AvGrav is now free to download, and the calculator is free for every fuel. The full logbook is AvGrav Pro, one purchase. If you bought AvGrav, all of it is already yours.</p>"
PRO = "AvGrav Pro, one purchase, adds tanks, initials, photos, and exports."
SWAPS = [
    (r"It's \$0\.99 with no subscription, and it's a reference tool", "The calculator is free, and it's a reference tool"),
    (r"It's \$0\.99 once, with no subscription, and it's a reference tool", "The calculator is free, and it's a reference tool"),
    (r"It's \$0\.99 once, with no account, and the readings", "The calculator is free, with no account, and the readings"),
    (r"and saves it with the time, the tank or truck, photos, and a note, for \$0\.99 with no subscription\.", "and saves it with the time and a note, free. " + PRO),
]
ONE = {
    "avgrav-blog/api-gravity-specific-gravity-density-conversion.html": [
        (r"and it's now \$0\.99\.</p>", "and it's free.</p>"),
    ],
    "avgrav-blog/press-release-avgrav-launch.html": [
        (r"AvGrav makes no network requests at all, and every calculation", "AvGrav has no server and no tracking, and every calculation"),
        (r"AvGrav is a one-time purchase: \$0\.99, no subscription, no ads, no recurring fees\.", "AvGrav is free to download, with the whole calculator. The full logbook is AvGrav Pro, one $4.99 purchase, with no subscription and no ads."),
    ],
    "avgrav.html": [
        (r'"price": "0\.99"', '"price": "0"'),
        (r"One-time purchase: \$0\.99\. No subscriptions, no ads, no recurring fees\.", "Free to download, with the whole calculator. The full logbook is AvGrav Pro, one $4.99 purchase. No subscriptions, no ads."),
    ],
    "tools/avgrav-blog/README.md": [
        (r"- \$0\.99, once\. No subscription", "- Free, with the whole calculator and the 10 newest readings in History.\n  **AvGrav Pro** ($4.99, once) adds all of History, exports, tanks,\n  initials, and photos. No subscription"),
    ],
}


def main():
    go = "--go" in sys.argv
    files = sorted(glob.glob(os.path.join(ROOT, "avgrav-blog", "*.html")) + glob.glob(os.path.join(ROOT, "tools/avgrav-blog/posts", "*.json")))
    files += [os.path.join(ROOT, f) for f in ONE]
    out, left, count = {}, [], 0
    for path in files:
        name = os.path.relpath(path, ROOT)
        text = before = open(path, encoding="utf8").read()
        if name == NEWS:
            if NEWS_LINE not in text:
                text, n = re.subn(r"(<article[^>]*>.*?</h1>.*?)(<p>)", lambda m: m[1] + NEWS_LINE + "\n" + m[2], text, count=1, flags=re.S)
                if not n:
                    left.append(name + ": no place for the update line")
        else:
            for old, new in SWAPS + ONE.get(name, []):
                text = re.sub(old, lambda m: new, text)
            for line in text.splitlines():
                if re.search(r"(?<![\d.])0\.99(?!\d)", line) and "avgrav-now-99-cents" not in line and "Is Now $0.99" not in line:
                    left.append(name + ": " + line.strip()[:140])
        if text != before:
            out[path] = text
            count += 1
    print(count, "files would change" if not go else "files to change")
    if left:
        print("Not handled:")
        print("\n".join("  " + x for x in left))
        sys.exit(1)
    if go:
        for path, text in out.items():
            open(path, "w", encoding="utf8").write(text)
        print("done")


if __name__ == "__main__":
    main()
