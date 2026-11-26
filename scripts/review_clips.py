"""
Review clip drafts before they reach the app. Nothing is published without a human "yes".

Reads content/drafts/clips.json (written by find_clips.py), walks you through each
draft, and writes every APPROVED clip to public/content/clips.json for the app.

Usage:
  python scripts/review_clips.py              # interactive review of pending drafts
  python scripts/review_clips.py --all        # re-review everything, including approved
  python scripts/review_clips.py --list       # just show status of every clip
  python scripts/review_clips.py --approve ID [ID ...]
  python scripts/review_clips.py --reject ID [ID ...]
  python scripts/review_clips.py --publish    # only re-export approved clips

Interactive keys:  a = approve   r = reject   e = edit a caption   s = skip   q = save & quit
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import chess

ROOT = Path(__file__).resolve().parent.parent
DRAFTS = ROOT / "content" / "drafts" / "clips.json"
PUBLIC = ROOT / "public" / "content" / "clips.json"

EDITABLE = {"1": ("title", None), "2": ("hook", None), "3": ("puzzle", "caption"),
            "4": ("puzzle", "prompt"), "5": ("outro", None)}


def load() -> list[dict]:
    if not DRAFTS.exists():
        sys.exit(f"No drafts at {DRAFTS}. Run scripts/find_clips.py first.")
    return json.loads(DRAFTS.read_text(encoding="utf-8"))


def save(clips: list[dict]) -> None:
    DRAFTS.write_text(json.dumps(clips, indent=2, ensure_ascii=False), encoding="utf-8")
    approved = [{k: v for k, v in c.items() if not k.startswith("_")} for c in clips if c["status"] == "approved"]
    PUBLIC.parent.mkdir(parents=True, exist_ok=True)
    PUBLIC.write_text(json.dumps(approved, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    print(f"Saved. {len(approved)} approved clip(s) published to {PUBLIC.relative_to(ROOT)}")


def validate(c: dict) -> list[str]:
    """Catch broken specs before a human wastes time on them."""
    problems = []
    try:
        b = chess.Board(c["startFen"])
        for s in c["intro"]:
            m = chess.Move.from_uci(s["move"])
            if m not in b.legal_moves:
                problems.append(f"illegal intro move {s['move']}")
                break
            b.push(m)
        for u in c["puzzle"]["moves"]:
            m = chess.Move.from_uci(u)
            if m not in b.legal_moves:
                problems.append(f"illegal puzzle move {u}")
                break
            b.push(m)
    except ValueError as e:
        problems.append(str(e))
    if len(c["puzzle"]["moves"]) % 2 != 0:
        problems.append("puzzle should end on the solver's move (odd number of solution moves)")
    for field in (c.get("hook", ""), c["puzzle"].get("caption", ""), c.get("outro", "")):
        if len(field) > 160:
            problems.append(f"caption too long ({len(field)} chars): {field[:40]}...")
    return problems


def show(c: dict, i: int, n: int) -> None:
    board = chess.Board(c["startFen"])
    for s in c["intro"]:
        board.push_uci(s["move"])
    board.push_uci(c["puzzle"]["moves"][0])
    print("\n" + "=" * 64)
    print(f"[{i}/{n}]  {c['id']}   status: {c['status'].upper()}")
    print(f"{c['white']} vs {c['black']} - {c['event']} {c['year']}")
    print("=" * 64)
    print(board.unicode(invert_color=True, borders=False, orientation=board.turn))
    f = c.get("_facts", {})
    if f:
        print(f"\nIntro played: {f.get('introSan')}   Mistake: {f.get('mistakeSan')}")
        print(f"Solution:     {f.get('solutionSan')}   (matches game: {f.get('matchesGame')})")
    print(f"\n 1 title  : {c['title']}")
    print(f" 2 hook   : {c['hook']}")
    for j, s in enumerate(c["intro"]):
        if s.get("caption"):
            print(f"   intro[{j}]: {s['caption']}")
    print(f" 3 pause  : {c['puzzle']['caption']}")
    print(f" 4 prompt : {c['puzzle']['prompt']}")
    print(f" 5 outro  : {c['outro']}")
    for p in validate(c):
        print(f" !! {p}")


def edit(c: dict) -> None:
    key = input("Edit which? 1-5, or iN for intro caption N: ").strip()
    if key.startswith("i") and key[1:].isdigit() and int(key[1:]) < len(c["intro"]):
        step = c["intro"][int(key[1:])]
        new = input(f"New caption (blank = remove) [{step.get('caption', '')}]: ").strip()
        if new:
            step["caption"] = new
        else:
            step.pop("caption", None)
        return
    if key not in EDITABLE:
        return
    a, b = EDITABLE[key]
    old = c[a][b] if b else c[a]
    new = input(f"New text [{old}]: ").strip()
    if new:
        if b:
            c[a][b] = new
        else:
            c[a] = new
    c.setdefault("_facts", {})["editedByHuman"] = True


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--list", action="store_true")
    ap.add_argument("--approve", nargs="+")
    ap.add_argument("--reject", nargs="+")
    ap.add_argument("--publish", action="store_true")
    args = ap.parse_args()
    clips = load()
    ids = {c["id"]: c for c in clips}

    if args.list:
        for c in clips:
            bad = " (INVALID)" if validate(c) else ""
            print(f"{c['status']:9} {c['id']:14} {c['title'][:34]:34} {c['theme']}{bad}")
        return
    if args.approve or args.reject:
        for cid, status in [(x, "approved") for x in args.approve or []] + [(x, "rejected") for x in args.reject or []]:
            if cid not in ids:
                sys.exit(f"Unknown clip id {cid}")
            if status == "approved" and validate(ids[cid]):
                sys.exit(f"{cid} has problems, fix them first: {validate(ids[cid])}")
            ids[cid]["status"] = status
        save(clips)
        return
    if args.publish:
        save(clips)
        return

    queue = [c for c in clips if args.all or c["status"] == "draft"]
    if not queue:
        print("Nothing to review. (Use --all to re-review approved clips.)")
        return
    for i, c in enumerate(queue, 1):
        while True:
            show(c, i, len(queue))
            choice = input("\n[a]pprove [r]eject [e]dit [s]kip [q]uit > ").strip().lower()
            if choice == "a":
                if validate(c):
                    print("Fix the problems above first.")
                    continue
                c["status"] = "approved"; break
            if choice == "r":
                c["status"] = "rejected"; break
            if choice == "e":
                edit(c); continue
            if choice == "s":
                break
            if choice == "q":
                save(clips); return
    save(clips)


if __name__ == "__main__":
    main()
