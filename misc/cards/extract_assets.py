#!/usr/bin/env python3
"""
One-time asset and artwork extractor from GIMP XCF files (editions 1-5).

Run via GIMP 3.x python-fu batch mode:
  flatpak run org.gimp.GIMP --batch-interpreter=python-fu-eval -b \
    'import sys; sys.argv = ["extract_assets.py", "/home/christopher/Downloads/oc", "--artworks-only", "--editions", "5"]; \
     exec(open("misc/cards/extract_assets.py").read())'

Outputs:
  - misc/cards/assets/   : Shared template chrome, backgrounds, module parts, icons, schemes
  - misc/cards/artwork/  : Flattened 681x437 artwork crops (<id>.png) for editions 1-5

Modes: --shared-only, --artworks-only, --footers-only (footer edition icons,
optionally redirected with --footer-out <dir>); --editions <list> filters the
editions for artwork/footer extraction (default 1,2,3,4,5).

Artwork extraction only produces ids defined in misc/cards/cards.csv, so XCF
files without a matching CSV row (e.g. unreleased card designs) are skipped.
"""

import os
import re
import signal
import sys
from pathlib import Path
from gi.repository import Gimp, Gio

SCRIPT_DIR = Path(os.environ.get("OC_CARDS_DIR") or (Path.cwd() / "misc" / "cards" if (Path.cwd() / "misc" / "cards").is_dir() else Path.cwd()))
ASSETS_DIR = SCRIPT_DIR / "assets"
ARTWORK_DIR = SCRIPT_DIR / "artwork"


def find_layer_by_path(img, path):
    cur = img
    for idx, names in enumerate(path):
        if isinstance(names, str):
            names = [names]
        items = cur.get_layers() if idx == 0 else cur.get_children()
        found = None
        for name in names:
            for item in items:
                if item.get_name() == name:
                    found = item
                    break
            if found:
                break
        if not found:
            return None
        cur = found
    return cur


def find_path_by_name(container, target_name, is_root=True):
    items = container.get_layers() if is_root else container.get_children()
    for item in items:
        if item.get_name() == target_name:
            return [item]
        if item.is_group():
            sub = find_path_by_name(item, target_name, is_root=False)
            if sub:
                return [item] + sub
    return None


def set_all_visible(items, visible):
    for item in items:
        item.set_visible(visible)
        if item.is_group():
            set_all_visible(item.get_children(), visible)


def export_paths(img, layer_paths, out_path, crop=None, force_children=True):
    """Export the union of the given layer paths from img to out_path."""
    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    dup = img.duplicate()
    try:
        set_all_visible(dup.get_layers(), False)
        any_shown = False
        for path in layer_paths:
            # Walk and turn on every ancestor along the path
            cur = dup
            ok = True
            target = None
            for idx, names in enumerate(path):
                if isinstance(names, str):
                    names = [names]
                items = cur.get_layers() if idx == 0 else cur.get_children()
                found = None
                for name in names:
                    for item in items:
                        if item.get_name() == name:
                            found = item
                            break
                    if found:
                        break
                if not found:
                    ok = False
                    break
                found.set_visible(True)
                cur = found
                target = found
            if ok and target is not None:
                any_shown = True
                if force_children and target.is_group():
                    set_all_visible(target.get_children(), True)

        if not any_shown:
            print(f"  WARN: No layers found for {out_path}")
            return False

        merged = dup.merge_visible_layers(Gimp.MergeType.CLIP_TO_IMAGE)
        if merged is None:
            print(f"  WARN: Nothing merged for {out_path}")
            return False
        if crop is not None:
            x, y, w, h = crop
            dup.crop(w, h, x, y)
        Gimp.file_save(Gimp.RunMode.NONINTERACTIVE, dup, Gio.File.new_for_path(str(out_path)), None)
        return True
    finally:
        dup.delete()


def export_isolated_subtree(img, target_name, out_path, crop=None, parent_path=None):
    """Export target_name preserving original visibility of its own descendants."""
    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    dup = img.duplicate()
    try:
        if parent_path:
            cur = dup
            path = []
            for idx, names in enumerate(parent_path):
                if isinstance(names, str):
                    names = [names]
                items = cur.get_layers() if idx == 0 else cur.get_children()
                found = None
                for name in names:
                    for item in items:
                        if item.get_name() == name:
                            found = item
                            break
                    if found:
                        break
                if not found:
                    path = None
                    break
                path.append(found)
                cur = found
            if path:
                sub = find_path_by_name(cur, target_name, is_root=False)
                path = (path + sub) if sub else None
        else:
            path = find_path_by_name(dup, target_name, is_root=True)
        if not path:
            print(f"  WARN: Subtree {target_name} not found for {out_path}")
            return False
        target = path[-1]
        # Hide everything except ancestors of target and descendants of target
        keep_ids = {id(layer) for layer in path}

        def walk_hide(items):
            for item in items:
                if item is target:
                    item.set_visible(True)
                    # Keep descendant visibilities intact!
                elif id(item) in keep_ids:
                    item.set_visible(True)
                    if item.is_group():
                        walk_hide(item.get_children())
                else:
                    item.set_visible(False)

        walk_hide(dup.get_layers())
        merged = dup.merge_visible_layers(Gimp.MergeType.CLIP_TO_IMAGE)
        if merged is None:
            print(f"  WARN: Nothing merged for {out_path}")
            return False
        if crop is not None:
            x, y, w, h = crop
            dup.crop(w, h, x, y)
        Gimp.file_save(Gimp.RunMode.NONINTERACTIVE, dup, Gio.File.new_for_path(str(out_path)), None)
        return True
    finally:
        dup.delete()


FOOTER_EDITION_FILES = {
    1: "1/01_materiedesintegrator.xcf",
    2: "2/01_morgenroete.xcf",
    3: "3/01_io.xcf",
    4: "4/01_guillotine.xcf",
    5: "5/01_nukleare_apokalypse.xcf",
}


def extract_footer_icons(oc_dir, editions, out_dir):
    """Export the footer edition icon of each edition to out_dir/edition_<n>.png."""
    out_dir = Path(out_dir)
    for ed in editions:
        rel = FOOTER_EDITION_FILES.get(ed)
        if rel is None:
            print(f"  WARN: No footer source file known for edition {ed}")
            continue
        epath = oc_dir / rel
        eimg = Gimp.file_load(Gimp.RunMode.NONINTERACTIVE, Gio.File.new_for_path(str(epath)))
        try:
            export_paths(
                eimg,
                [["card", ["footer", "footer-Kopie"], ["footer_edition_icon", "footer_edition_icon #1"]]],
                out_dir / f"edition_{ed}.png",
            )
        finally:
            eimg.delete()


def extract_shared_assets(oc_dir):
    print("=== Extracting shared template assets ===")
    p_01 = oc_dir / "1" / "01_materiedesintegrator.xcf"
    img01 = Gimp.file_load(Gimp.RunMode.NONINTERACTIVE, Gio.File.new_for_path(str(p_01)))
    try:
        # Card border & image border
        export_paths(img01, [[["card_border-Kopie", "card_border"]]], ASSETS_DIR / "card_border.png")
        export_paths(
            img01,
            [
                ["card", "image", "image_border_light"],
                ["card", "image", "image_border_blue_shine"],
                ["card", "image", "image_border_blue_shine_fuzzy"],
            ],
            ASSETS_DIR / "image_border.png",
        )

        # Backgrounds
        bg_root = ["background-Kopie", "background"]
        export_paths(
            img01,
            [[bg_root, "black_bg"]],
            ASSETS_DIR / "backgrounds" / "black_bg.png",
        )
        export_paths(
            img01,
            [[bg_root, "background_grid"]],
            ASSETS_DIR / "backgrounds" / "background_grid.png",
        )
        bg_types = {
            "hull": "hull_bg",
            "orb": "orb_bg",
            "tactic_intelligence": "tactic_intelligence_bg",
            "tactic_trade": "tactic_trade_bg",
            "tactic_science": "tactic_science_bg",
            "tactic_military": "tactic_military_bg",
            "equipment_weapon": "equipment_weapon_bg",
            "equipment_defense": "equipment_defense_bg",
            "equipment_other": "equipment_other_bg",
            "infrastructure_energy": "infrastructure_energy_bg",
            "infrastructure_planetary": "infrastructure_planetary_bg",
            "infrastructure_others": "infrastrcuture_others_bg",
        }
        for out_name, layer_name in bg_types.items():
            export_paths(
                img01,
                [[bg_root, ["background_types", "types"], layer_name]],
                ASSETS_DIR / "backgrounds" / f"{out_name}.png",
            )

        # Header left
        export_paths(
            img01,
            [
                ["card", "header", "header_left", "header_left_inner"],
                ["card", "header", "header_left", "header_left_center_shine"],
            ],
            ASSETS_DIR / "header" / "left_inner.png",
        )
        for side in ["top", "right", "left", "bottom"]:
            for color in ["red", "blue"]:
                export_paths(
                    img01,
                    [
                        ["card", "header", "header_left", f"header_left_outer_{side}", f"header_left_outer_{side}_light"],
                        ["card", "header", "header_left", f"header_left_outer_{side}", f"header_left_outer_{side}_{color}_shine"],
                    ],
                    ASSETS_DIR / "header" / f"left_outer_{side}_{color}.png",
                )

        type_icons = {
            "tactic": ["header_left_icon_tactic"],
            "equipment": ["header_left_icon_equipment"],
            "hull": ["header_left_icon_ship", "header_left_icon_hull"],
            "infrastructure": ["header_left_icon_planetary", "header_left_icon_infrastructure"],
            "orb": ["header_left_icon_moon", "header_left_icon_orb"],
        }
        for out_name, layer_names in type_icons.items():
            export_paths(
                img01,
                [["card", "header", "header_left", "header_left_icon", layer_names]],
                ASSETS_DIR / "header" / f"left_icon_{out_name}.png",
            )

        export_paths(
            img01,
            [["card", "header", "header_title", "header_title_underline"]],
            ASSETS_DIR / "header" / "title_underline.png",
        )

        # Rarity
        for i in range(1, 6):
            for color in ["red", "blue"]:
                export_paths(
                    img01,
                    [["card", "rarity", f"rarity{i}_{color}"]],
                    ASSETS_DIR / "rarity" / f"rarity{i}_{color}.png",
                )

        # Textbox chrome
        export_paths(
            img01,
            [["card", "textbox", "textbox-fill"], ["card", "textbox", "textbox-border"]],
            ASSETS_DIR / "textbox" / "textbox_bg.png",
        )
        export_paths(
            img01,
            [
                ["card", "textbox", "textbox_tag", "textbox_tag_border_spark"],
                ["card", "textbox", "textbox_tag", "textbox_tag_border"],
                ["card", "textbox", "textbox_tag", "textbox_tag_fill"],
            ],
            ASSETS_DIR / "textbox" / "textbox_tag.png",
        )

        # Footer image icon
        export_paths(
            img01,
            [["card", "footer", "footer_image_icon"]],
            ASSETS_DIR / "footer" / "image_icon.png",
        )

        # Modules (cropped to 106x62 at 62,158 for module1, 160,158 for module2)
        export_paths(
            img01,
            [["card", "modules", "module1", "module1_border_light"]],
            ASSETS_DIR / "modules" / "border_light.png",
            crop=(62, 158, 106, 62),
        )
        export_paths(
            img01,
            [
                ["card", "modules", "module1", "module1_color", "module1_blue_fill"],
                ["card", "modules", "module1", "module1_color", "module1_border_blue_shine"],
            ],
            ASSETS_DIR / "modules" / "color_blue.png",
            crop=(62, 158, 106, 62),
        )
        export_paths(
            img01,
            [
                ["card", "modules", "module1", "module1_color", "module1_red_fill"],
                ["card", "modules", "module1", "module1_color", "module1_border_red_shine"],
            ],
            ASSETS_DIR / "modules" / "color_red.png",
            crop=(62, 158, 106, 62),
        )
        export_paths(
            img01,
            [
                ["card", "modules", "module2", "module2_color", "module2_yellow_fill"],
                ["card", "modules", "module2", "module2_color", "module2_border_yellow_shine"],
            ],
            ASSETS_DIR / "modules" / "color_yellow.png",
            crop=(160, 158, 107, 62),
        )
        # Compensate for GIMP 16-bit linear RGB compositing vs browser sRGB compositing
        try:
            from PIL import Image

            for cname in ("color_blue.png", "color_red.png", "color_yellow.png"):
                cpath = ASSETS_DIR / "modules" / cname
                if cpath.exists():
                    cim = Image.open(cpath).convert("RGBA")
                    cr, cg, cb, ca = cim.split()
                    ca_fixed = ca.point(lambda v: 0 if v == 0 else min(255, round(255 * ((v / 255.0) ** (1.0 / 2.2)))))
                    Image.merge("RGBA", (cr, cg, cb, ca_fixed)).save(cpath)
        except Exception as exc:
            print(f"  WARN: Could not gamma-adjust module colors: {exc}")

        mod_icons = {
            "socket_a": "module1_icon_socket_a",
            "socket_b": "module1_icon_socket_b",
            "socket_c": "module1_icon_socket_c",
            "socket_d": "module1_icon_socket_d",
            "socket_e": "module1_icon_socket_e",
            "socket_f": "module1_icon_socket_f",
            "socket_g": "module1_icon_socket_g",
            "energy": "module1_icon_energy",
            "speed": "module1_icon_speed",
            "hull": "module1_icon_hull",
            "armour": "module1_icon_armor",
            "shield": "module1_icon_shield",
            "abm": "module1_icon_abm",
            "damage": "module1_icon_damage",
        }
        for out_name, layer_name in mod_icons.items():
            export_paths(
                img01,
                [["card", "modules", "module1", "module1_icons", layer_name]],
                ASSETS_DIR / "modules" / "icons" / f"{out_name}.png",
                crop=(78, 168, 46, 44),
            )
    finally:
        img01.delete()

    # socket_c..g are sometimes un-rendered text layers in 01; check 01/template.xcf for them + header_right from 03_gauss_kanone.xcf
    p_03 = oc_dir / "1" / "03_gauss_kanone.xcf"
    img03 = Gimp.file_load(Gimp.RunMode.NONINTERACTIVE, Gio.File.new_for_path(str(p_03)))
    try:
        export_paths(
            img03,
            [
                ["card", "header", "header_right", "header_right_center"],
                ["card", "header", "header_right", "header_right_outer_shine"],
                ["card", "header", "header_right", "header_right_text_shine"],
            ],
            ASSETS_DIR / "header" / "right_base.png",
        )
        for seg in range(1, 5):
            export_paths(
                img03,
                [
                    ["card", "header", "header_right", "header_right_inner", f"header_right_inner_light{seg}"],
                    ["card", "header", "header_right", "header_right_inner", f"header_right_inner_shine{seg}"],
                ],
                ASSETS_DIR / "header" / f"right_seg_{seg}.png",
            )
    finally:
        img03.delete()

    # Control icon from 1/16_kreuzer_kern_1.xcf (module5)
    p_16 = oc_dir / "1" / "16_kreuzer_kern_1.xcf"
    img16 = Gimp.file_load(Gimp.RunMode.NONINTERACTIVE, Gio.File.new_for_path(str(p_16)))
    try:
        m5 = find_layer_by_path(img16, ["card", "modules", "module5"])
        if m5:
            _, mx, my = m5.get_offsets()
            export_paths(
                img16,
                [["card", "modules", "module5", ["module5_icons", "module2_icons #3"], ["module5_icon_control", "module5_icon_control-Kopie", "module2_icon_control #3"]]],
                ASSETS_DIR / "modules" / "icons" / "control.png",
                crop=(mx + 16, my + 10, 46, 44),
            )
    finally:
        img16.delete()

    # Fallback check: export control icon from 4/50_korvette.xcf if needed
    if not (ASSETS_DIR / "modules" / "icons" / "control.png").exists():
        p_450 = oc_dir / "4" / "50_korvette.xcf"
        img450 = Gimp.file_load(Gimp.RunMode.NONINTERACTIVE, Gio.File.new_for_path(str(p_450)))
        try:
            # Find any visible control icon layer
            ctrl = None
            mods = find_layer_by_path(img450, ["card", "modules"])
            for m in mods.get_children():
                if not m.get_visible():
                    continue
                for mc in m.get_children():
                    if mc.is_group() and "_icons" in mc.get_name():
                        for ic in mc.get_children():
                            if ic.get_visible() and "control" in ic.get_name():
                                ctrl = (m, mc, ic)
                                break
            if ctrl:
                m, mc, ic = ctrl
                _, mx, my = m.get_offsets()
                export_paths(
                    img450,
                    [["card", "modules", m.get_name(), mc.get_name(), ic.get_name()]],
                    ASSETS_DIR / "modules" / "icons" / "control.png",
                    crop=(mx + 16, my + 10, 46, 44),
                )
        finally:
            img450.delete()

    # Defense textbox symbols: ring_red (armour), ring_teal (shield/abm) + armour, shield, abm
    symbol_sources = [
        ("armour", oc_dir / "1" / "04_ablative_magnetpanzerung.xcf", "ring_red.png"),
        ("shield", oc_dir / "1" / "12_titan.xcf", None),
        ("abm", oc_dir / "1" / "30_flakartillerie.xcf", "ring_teal.png"),
    ]
    for sym_name, spath, ring_out in symbol_sources:
        simg = Gimp.file_load(Gimp.RunMode.NONINTERACTIVE, Gio.File.new_for_path(str(spath)))
        try:
            sym_grp = find_layer_by_path(simg, ["card", "textbox", "textbox_symbol"])
            if sym_grp:
                ring = find_layer_by_path(simg, ["card", "textbox", "textbox_symbol", "textbox_symbol_ring"])
                if ring_out and ring:
                    _, rx, ry = ring.get_offsets()
                    export_paths(
                        simg,
                        [["card", "textbox", "textbox_symbol", "textbox_symbol_ring"]],
                        ASSETS_DIR / "symbols" / ring_out,
                        crop=(rx, ry, ring.get_width(), ring.get_height()),
                    )
                icon = find_layer_by_path(simg, ["card", "textbox", "textbox_symbol", "textbox_symbol_icon"])
                if icon and ring:
                    _, rx, ry = ring.get_offsets()
                    export_paths(
                        simg,
                        [["card", "textbox", "textbox_symbol", "textbox_symbol_icon"]],
                        ASSETS_DIR / "symbols" / f"{sym_name}.png",
                        crop=(rx, ry, ring.get_width(), ring.get_height()),
                    )
        finally:
            simg.delete()

    # Footer edition icons (editions 1..4)
    extract_footer_icons(oc_dir, [1, 2, 3, 4], ASSETS_DIR / "footer")

    # Hull schematics (14 unique multi-part hulls)
    hull_schemes = {
        "sternbasis": oc_dir / "1" / "02_sternbasis_1.xcf",
        "raumstation": oc_dir / "1" / "11_raumstation_3.xcf",
        "kreuzer_kern": oc_dir / "1" / "16_kreuzer_kern_1.xcf",
        "kreuzer_bug": oc_dir / "1" / "20_kreuzer_bug_2.xcf",
        "kreuzer_heck": oc_dir / "1" / "22_kreuzer_heck_1.xcf",
        "fregatte_bug": oc_dir / "1" / "31_fregatte_bug_1.xcf",
        "fregatte_heck": oc_dir / "1" / "32_fregatte_heck_2.xcf",
        "zerstoerer_bug": oc_dir / "1" / "77_zerstoerer_bug_1.xcf",
        "zerstoerer_heck": oc_dir / "1" / "78_zerstoerer_heck_1.xcf",
        "schwerer_frachter_bug": oc_dir / "2" / "21_schwerer_frachter_bug_2.xcf",
        "schwerer_frachter_heck": oc_dir / "2" / "26_schwerer_frachter_heck_2.xcf",
        "schlachtschiff_bug": oc_dir / "3" / "06_schlachtschiff_bug_2.xcf",
        "schlachtschiff_kern": oc_dir / "3" / "08_schlachtschiff_kern_1.xcf",
        "schlachtschiff_heck": oc_dir / "3" / "09_schlachtschiff_heck_1.xcf",
    }
    for sname, spath in hull_schemes.items():
        simg = Gimp.file_load(Gimp.RunMode.NONINTERACTIVE, Gio.File.new_for_path(str(spath)))
        try:
            tb = find_layer_by_path(simg, ["card", "textbox"])
            exported = False
            if tb:
                for child in tb.get_children():
                    cname = child.get_name()
                    if child.get_visible() and ("scheme" in cname or "Eingefügte" in cname):
                        exported = export_isolated_subtree(
                            simg, cname, ASSETS_DIR / "schemes" / f"{sname}.png", parent_path=["card", "textbox"]
                        )
                        break
            if not exported:
                print(f"  WARN: Could not export scheme {sname} from {spath}")
        finally:
            simg.delete()


def extract_all_artworks(oc_dir, editions):
    print(f"=== Extracting card artworks (editions {','.join(editions)}) ===")
    csv_ids = None
    csv_path = SCRIPT_DIR / "cards.csv"
    if csv_path.exists():
        import csv

        with open(csv_path, newline="", encoding="utf-8") as f:
            csv_ids = {row["id"] for row in csv.DictReader(f, delimiter=";")}
    ARTWORK_DIR.mkdir(parents=True, exist_ok=True)
    count = 0
    for ed in editions:
        folder = oc_dir / ed
        for fname in sorted(os.listdir(folder)):
            if not fname.endswith(".xcf"):
                continue
            m = re.match(r"^(\d+)_", fname)
            if not m:
                continue
            cid = f"{ed}{m.group(1)}"
            if csv_ids is not None and cid not in csv_ids:
                print(f"  SKIP: {fname} -> id {cid} not in cards.csv")
                continue
            out_path = ARTWORK_DIR / f"{cid}.png"
            if out_path.exists():
                count += 1
                continue
            img = Gimp.file_load(Gimp.RunMode.NONINTERACTIVE, Gio.File.new_for_path(str(folder / fname)))
            try:
                ok = export_isolated_subtree(img, "image_artwork", out_path, crop=(70, 226, 681, 437))
                if not ok:
                    # Fallback: isolate whole image group without border layers
                    ok = export_isolated_subtree(img, "image", out_path, crop=(70, 226, 681, 437))
                if ok:
                    count += 1
                    if count % 25 == 0:
                        print(f"  Extracted {count} artworks...")
            finally:
                img.delete()
    print(f"Done: {count} artworks in {ARTWORK_DIR}")


def main():
    args = sys.argv[1:]
    mode = "all"
    if "--shared-only" in args:
        mode = "shared"
        args.remove("--shared-only")
    elif "--artworks-only" in args:
        mode = "artworks"
        args.remove("--artworks-only")
    elif "--footers-only" in args:
        mode = "footers"
        args.remove("--footers-only")
    editions = ["1", "2", "3", "4", "5"]
    if "--editions" in args:
        idx = args.index("--editions")
        editions = [e.strip() for e in args[idx + 1].split(",")]
        del args[idx : idx + 2]
    footer_out = None
    if "--footer-out" in args:
        idx = args.index("--footer-out")
        footer_out = Path(args[idx + 1]).expanduser()
        del args[idx : idx + 2]
    oc_dir = Path(args[0]).expanduser() if args else Path("~/Downloads/oc").expanduser()
    if mode in ("all", "shared"):
        extract_shared_assets(oc_dir)
    if mode in ("all", "artworks"):
        extract_all_artworks(oc_dir, editions)
    if mode == "footers":
        extract_footer_icons(oc_dir, [int(e) for e in editions], footer_out or (ASSETS_DIR / "footer"))


if __name__ == "__main__":
    main()
