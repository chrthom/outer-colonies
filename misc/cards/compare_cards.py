#!/usr/bin/env python3
"""
Compare generated card PNGs (misc/cards/out/cards_full/<id>.png) against
original GIMP PNG exports in ~/Downloads/oc/{1..4}/.
"""

import os
import re
import sys
from pathlib import Path
from PIL import Image, ImageChops, ImageStat

SCRIPT_DIR = Path(__file__).resolve().parent
GEN_DIR = SCRIPT_DIR / "out" / "cards_full"
DIFF_DIR = SCRIPT_DIR / "out" / "diffs"


def find_originals(oc_dir: Path):
    originals = {}
    for ed in ["1", "2", "3", "4"]:
        folder = oc_dir / ed
        if not folder.is_dir():
            continue
        for fname in sorted(os.listdir(folder)):
            if not fname.lower().endswith(".png"):
                continue
            m = re.match(r"^(\d+)_", fname)
            if not m:
                continue
            cid = f"{ed}{m.group(1)}"
            originals[cid] = folder / fname
    return originals


def main():
    oc_dir = Path(sys.argv[1]).expanduser() if len(sys.argv) > 1 else Path("~/Downloads/oc").expanduser()
    originals = find_originals(oc_dir)
    gen_files = sorted(GEN_DIR.glob("*.png"))
    if not gen_files:
        print(f"No generated PNGs in {GEN_DIR}")
        sys.exit(1)

    DIFF_DIR.mkdir(parents=True, exist_ok=True)
    scores = []

    for gpath in gen_files:
        cid = gpath.stem
        opath = originals.get(cid)
        if not opath:
            print(f"WARN: No original PNG for {cid}")
            continue

        gen = Image.open(gpath).convert("RGB")
        orig = Image.open(opath).convert("RGB")
        if gen.size != orig.size:
            print(f"SIZE MISMATCH {cid}: gen={gen.size} orig={orig.size}")
            continue

        diff = ImageChops.difference(orig, gen)
        stat = ImageStat.Stat(diff)
        mae = sum(stat.mean) / 3.0

        # Artwork window check (70, 226, 751, 663)
        art_diff = diff.crop((70, 226, 751, 663))
        art_mae = sum(ImageStat.Stat(art_diff).mean) / 3.0

        scores.append((mae, art_mae, cid, opath, gpath))

    scores.sort(reverse=True)
    print(f"Compared {len(scores)} cards.")
    if not scores:
        return

    avg_mae = sum(s[0] for s in scores) / len(scores)
    avg_art = sum(s[1] for s in scores) / len(scores)
    print(f"Average MAE: {avg_mae:.2f} / 255  |  Artwork MAE: {avg_art:.2f} / 255")
    print("\nTop 15 largest diffs:")
    for mae, art_mae, cid, opath, gpath in scores[:15]:
        print(f"  {cid}: MAE={mae:.2f}, art_MAE={art_mae:.2f} ({opath.name})")

    print("\nTop 5 closest matches:")
    for mae, art_mae, cid, opath, _ in scores[-5:]:
        print(f"  {cid}: MAE={mae:.2f}, art_MAE={art_mae:.2f} ({opath.name})")

    # Save side-by-side diffs for top 6 worst + 101 + 102 + 112 + 108
    sample_ids = {s[2] for s in scores[:6]} | {"101", "102", "108", "112"}
    for mae, art_mae, cid, opath, gpath in scores:
        if cid not in sample_ids:
            continue
        orig = Image.open(opath).convert("RGB")
        gen = Image.open(gpath).convert("RGB")
        diff = ImageChops.difference(orig, gen)
        amp = diff.point(lambda p: min(255, p * 4))
        combo = Image.new("RGB", (822 * 3, 1122))
        combo.paste(orig, (0, 0))
        combo.paste(gen, (822, 0))
        combo.paste(amp, (822 * 2, 0))
        combo.save(DIFF_DIR / f"diff_{cid}.png")
    print(f"Saved visual diff sheets to {DIFF_DIR}")


if __name__ == "__main__":
    main()
