#!/usr/bin/env python3
"""Crop tight inline icons from extracted GIMP icon layers into assets/inline_icons/."""

from pathlib import Path
from PIL import Image

ASSETS_DIR = Path(__file__).resolve().parent / "assets"
INLINE_DIR = ASSETS_DIR / "inline_icons"


def crop_tight(src: Path, dst: Path):
    if not src.exists():
        print(f"WARN: Missing source icon {src}")
        return
    im = Image.open(src).convert("RGBA")
    bbox = im.getbbox()
    if not bbox:
        print(f"WARN: Empty icon {src}")
        return
    dst.parent.mkdir(parents=True, exist_ok=True)
    im.crop(bbox).save(dst)


def main():
    mapping = {
        "tactic": ASSETS_DIR / "header" / "left_icon_tactic.png",
        "equipment": ASSETS_DIR / "header" / "left_icon_equipment.png",
        "hull": ASSETS_DIR / "header" / "left_icon_hull.png",
        "infrastructure": ASSETS_DIR / "header" / "left_icon_infrastructure.png",
        "orb": ASSETS_DIR / "header" / "left_icon_orb.png",
        "damage": ASSETS_DIR / "modules" / "icons" / "damage.png",
        "speed": ASSETS_DIR / "modules" / "icons" / "speed.png",
        "shield": ASSETS_DIR / "modules" / "icons" / "shield.png",
        "point_defense": ASSETS_DIR / "modules" / "icons" / "abm.png",
        "control": ASSETS_DIR / "modules" / "icons" / "control.png",
    }
    for name, src in mapping.items():
        crop_tight(src, INLINE_DIR / f"{name}.png")
    print(f"Prepared {len(mapping)} inline icons in {INLINE_DIR}")


if __name__ == "__main__":
    main()
