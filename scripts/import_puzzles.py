"""
Import Lichess puzzles into the app's content file.

Reads either:
  - the full Lichess puzzle database (lichess_db_puzzle.csv.zst or an unzipped .csv)
    from https://database.lichess.org/#puzzles
  - a spreadsheet (.xlsx) with the same columns (e.g. a hand-picked shortlist)

Filters for popular, well-tested puzzles, balances them across themes and
rating bands, checks every move is legal, and writes public/content/puzzles.json.

Usage:
  pip install chess zstandard openpyxl
  python scripts/import_puzzles.py lichess_db_puzzle.csv.zst
  python scripts/import_puzzles.py shortlist.xlsx --min-plays 0 --per-theme 100

Lichess puzzle data is CC0 (public domain).
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import math
import sys
from collections import defaultdict
from pathlib import Path

import chess

COLUMNS = ["PuzzleId", "FEN", "Moves", "Rating", "RatingDeviation", "Popularity",
           "NbPlays", "Themes", "GameUrl", "OpeningTags"]

# The "teaching theme" each puzzle is filed under. Earlier entries win, so a
# puzzle tagged both "fork" and "mateIn2" is filed as a fork lesson.
# Edit this list to shape the curriculum.
THEMES: dict[str, tuple[str, str]] = {
    # key: (display title, one-line lesson shown after solving)
    "smotheredMate":    ("Smothered mate", "The king is boxed in by its own pieces, so a single knight check is mate."),
    "backRankMate":     ("Back-rank mate", "A king stuck behind its own pawns can be mated on the back rank."),
    "fork":             ("Fork", "One piece attacks two targets at once, and only one can be saved."),
    "pin":              ("Pin", "A pinned piece can't move without exposing something more valuable behind it."),
    "skewer":           ("Skewer", "Attack the valuable piece first; when it moves, take what was behind it."),
    "discoveredAttack": ("Discovered attack", "Moving one piece unleashes an attack from the piece behind it."),
    "doubleCheck":      ("Double check", "Two pieces give check at once, so the king must move."),
    "deflection":       ("Deflection", "Pull a defender away from the square or piece it is guarding."),
    "attraction":       ("Attraction", "Lure a piece onto a square where it can be hit."),
    "clearance":        ("Clearance", "Move a piece out of the way to open a line for another."),
    "sacrifice":        ("Sacrifice", "Give up material to get something bigger back."),
    "quietMove":        ("Quiet move", "Not every winning move is a check or capture."),
    "hangingPiece":     ("Hanging piece", "Always check what is undefended, for both sides."),
    "trappedPiece":     ("Trapped piece", "A piece with no safe squares can be won."),
    "promotion":        ("Promotion", "Pushing a pawn to the end can decide the game."),
    "advancedPawn":     ("Advanced pawn", "A far-advanced pawn ties the opponent down."),
    "enPassant":        ("En passant", "The special pawn capture that catches people out."),
    "mateIn1":          ("Mate in 1", "Look at every check first. One of them is mate."),
    "mateIn2":          ("Mate in 2", "Force the reply, then deliver mate."),
    "mateIn3":          ("Mate in 3", "Calculate the forcing line all the way to the end."),
    "mateIn4":          ("Mate in 4", "Long forcing sequences start with checks."),
    "mate":             ("Checkmate", "Find the forcing line that ends the game."),
    "rookEndgame":      ("Rook endgame", "Active rooks win endgames."),
    "pawnEndgame":      ("Pawn endgame", "In pawn endings, every tempo counts."),
    "endgame":          ("Endgame technique", "Convert the advantage cleanly."),
    "crushing":         ("Win material", "Find the move that wins decisive material."),
    "advantage":        ("Gain the advantage", "Find the move that tips the balance."),
    "equality":         ("Save the game", "Find the move that holds the position."),
}

RATING_BANDS = [(0, 1000), (1000, 1400), (1400, 1800), (1800, 2200), (2200, 4000)]
BAND_NAMES = ["Beginner", "Improver", "Intermediate", "Advanced", "Expert"]


def read_rows(path: Path):
    """Yield dicts with Lichess column names from .csv, .csv.zst or .xlsx."""
    name = path.name.lower()
    if name.endswith(".xlsx"):
        import openpyxl
        ws = openpyxl.load_workbook(path, read_only=True).active
        rows = ws.iter_rows(values_only=True)
        header = [str(h) for h in next(rows)]
        for r in rows:
            yield {h: ("" if v is None else str(v)) for h, v in zip(header, r)}
        return
    if name.endswith(".zst"):
        import zstandard
        fh = path.open("rb")
        text = io.TextIOWrapper(zstandard.ZstdDecompressor().stream_reader(fh), encoding="utf-8")
    else:
        text = path.open(encoding="utf-8")
    with text:
        first = text.readline()
        header = first.strip().split(",")
        if header[0] != "PuzzleId":
            # Older dumps have no header row: treat the first line as data.
            text = io.StringIO(first + text.read())
            header = COLUMNS
        for r in csv.DictReader(text, fieldnames=header):
            yield r


def validate(fen: str, moves: list[str]) -> bool:
    """Every move must be legal, and the final move must not be missing."""
    try:
        board = chess.Board(fen)
        for uci in moves:
            move = chess.Move.from_uci(uci)
            if move not in board.legal_moves:
                return False
            board.push(move)
        return len(moves) >= 2
    except ValueError:
        return False


def teaching_theme(themes: list[str]) -> str | None:
    for key in THEMES:
        if key in themes:
            return key
    return None


def band_of(rating: int) -> int:
    for i, (lo, hi) in enumerate(RATING_BANDS):
        if lo <= rating < hi:
            return i
    return len(RATING_BANDS) - 1


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("source", type=Path, help=".csv, .csv.zst or .xlsx")
    ap.add_argument("-o", "--out", type=Path, default=Path(__file__).resolve().parent.parent / "public/content/puzzles.json")
    ap.add_argument("--min-popularity", type=int, default=85, help="Lichess popularity score, -100..100")
    ap.add_argument("--min-plays", type=int, default=1000, help="how many times it has been played")
    ap.add_argument("--max-deviation", type=int, default=90, help="rating deviation; lower = more reliable rating")
    ap.add_argument("--per-theme", type=int, default=40, help="max puzzles per teaching theme")
    args = ap.parse_args()

    # theme -> band -> list of candidates
    buckets: dict[str, dict[int, list[dict]]] = defaultdict(lambda: defaultdict(list))
    seen = kept = invalid = 0

    for r in read_rows(args.source):
        seen += 1
        try:
            rating, rd = int(r["Rating"]), int(r["RatingDeviation"])
            pop, plays = int(r["Popularity"]), int(r["NbPlays"])
        except (KeyError, ValueError):
            continue
        if pop < args.min_popularity or plays < args.min_plays or rd > args.max_deviation:
            continue
        themes = r["Themes"].split()
        key = teaching_theme(themes)
        if key is None:
            continue
        moves = r["Moves"].split()
        if not validate(r["FEN"], moves):
            invalid += 1
            continue
        kept += 1
        buckets[key][band_of(rating)].append({
            "id": r["PuzzleId"],
            "fen": r["FEN"],
            "moves": moves,
            "rating": rating,
            "themes": themes,
            "theme": key,
            "title": THEMES[key][0],
            "explanation": THEMES[key][1],
            "difficulty": BAND_NAMES[band_of(rating)],
            "points": max(20, round(rating / 20 / 5) * 5),
            "popularity": pop,
            "plays": plays,
            "gameUrl": r.get("GameUrl", ""),
            "openingTags": (r.get("OpeningTags") or "").split(),
            "_score": pop * math.log10(plays + 10),
        })
        if seen % 500_000 == 0:
            print(f"  read {seen:,} rows, {kept:,} candidates so far", file=sys.stderr)

    # Balance: round-robin across rating bands so each theme gets a spread
    # of difficulties, best-scoring puzzles first within each band.
    out: list[dict] = []
    summary = []
    for key in THEMES:
        bands = buckets.get(key)
        if not bands:
            continue
        for lst in bands.values():
            lst.sort(key=lambda p: p["_score"], reverse=True)
        chosen: list[dict] = []
        idx = {b: 0 for b in bands}
        while len(chosen) < args.per_theme and any(idx[b] < len(bands[b]) for b in bands):
            for b in sorted(bands):
                if idx[b] < len(bands[b]) and len(chosen) < args.per_theme:
                    chosen.append(bands[b][idx[b]])
                    idx[b] += 1
        chosen.sort(key=lambda p: p["rating"])
        summary.append(f"  {THEMES[key][0]:<20} {len(chosen):>4}  ({chosen[0]['rating']}-{chosen[-1]['rating']})")
        out.extend(chosen)

    for p in out:
        del p["_score"]

    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    print(f"Read {seen:,} rows, {kept:,} passed filters, {invalid} rejected as illegal.")
    print("\n".join(summary))
    print(f"Wrote {len(out)} puzzles to {args.out}")


if __name__ == "__main__":
    main()
