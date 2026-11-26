"""
Find "clip-worthy" moments in chess games and write clip specs (JSON) for the app.

Pipeline:  PGN --> Stockfish --> key moments --> clip spec drafts --> (review) --> app

A key moment is either:
  * a SWING: a move that throws away the game (win chance drops by --min-swing
    points or more) and leaves the opponent with one clearly best reply, or
  * a FINISHER: the start of the forced mate that ended the game.

Each clip = a few intro moves (auto-played with captions), then the app pauses
and the viewer must find the winning reply. Captions come from templates, or
from Claude with --llm (needs ANTHROPIC_API_KEY). Everything is written as a
DRAFT to content/drafts/clips.json. Nothing reaches the app until a human
approves it with scripts/review_clips.py.

Usage:
  pip install chess anthropic
  python scripts/find_clips.py content/games/classics.pgn
  python scripts/find_clips.py lichess_games.pgn --max-games 200 --min-elo 2200 --llm
  python scripts/find_clips.py games.pgn --stockfish "C:/tools/stockfish/stockfish.exe"

Stockfish: https://stockfishchess.org/download/ (GPL; it only runs here, offline,
and is never shipped inside the app).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import re
import shutil
import sys
from pathlib import Path

import chess
import chess.engine
import chess.pgn

ROOT = Path(__file__).resolve().parent.parent
DRAFTS = ROOT / "content" / "drafts" / "clips.json"
MATE_CP = 10_000


# ---------------------------------------------------------------- engine helpers

def find_stockfish(explicit: str | None) -> str:
    for cand in [explicit, shutil.which("stockfish"), "/usr/games/stockfish", "/opt/homebrew/bin/stockfish",
                 "/usr/local/bin/stockfish", "C:/Program Files/Stockfish/stockfish.exe"]:
        if cand and Path(cand).exists():
            return cand
    sys.exit("Stockfish not found. Install it (stockfishchess.org/download) or pass --stockfish PATH")


def cp_of(score: chess.engine.PovScore, pov: chess.Color) -> int:
    return score.pov(pov).score(mate_score=MATE_CP)


def win_pct(cp: int) -> float:
    """Lichess's centipawn -> win chance (0-100) curve."""
    cp = max(-1000, min(1000, cp))
    return 50 + 50 * (2 / (1 + math.exp(-0.00368208 * cp)) - 1)


# ---------------------------------------------------------------- text helpers

def surname(name: str) -> str:
    name = name.split("/")[0].strip()
    if "," in name:  # "Fischer, Robert James"
        return name.split(",")[0].strip()
    return name.split()[-1] if name.split() else name


def colour(c: chess.Color) -> str:
    return "White" if c == chess.WHITE else "Black"


def san_line(board: chess.Board, moves: list[chess.Move]) -> str:
    """'16.Qb8+ Nxb8 17.Rd8#' style text, starting from `board`."""
    b = board.copy()
    out = []
    for i, m in enumerate(moves):
        num = b.fullmove_number
        prefix = f"{num}." if b.turn == chess.WHITE else (f"{num}..." if i == 0 else "")
        out.append(prefix + b.san(m))
        b.push(m)
    return " ".join(out)


def move_label(board: chess.Board, move: chess.Move) -> str:
    num = board.fullmove_number
    return f"{num}.{board.san(move)}" if board.turn == chess.WHITE else f"{num}...{board.san(move)}"


# ---------------------------------------------------------------- analysis

def analyse_game(engine, game: chess.pgn.Game, limit: chess.engine.Limit):
    """Return list of (board_before, move, info) for every ply, plus final board."""
    board = game.board()
    plies = []
    for move in game.mainline_moves():
        info = engine.analyse(board, limit)
        plies.append((board.copy(), move, info))
        board.push(move)
    return plies, board


def is_unique_best(engine, board: chess.Board, limit: chess.engine.Limit, min_gap: float) -> tuple[bool, list[chess.Move], chess.engine.PovScore]:
    """Is the best move clearly better than the second best? Returns (unique, pv, score)."""
    infos = engine.analyse(board, limit, multipv=2)
    best = infos[0]
    pv, score = best.get("pv", []), best["score"]
    if len(infos) < 2 or "pv" not in infos[1]:
        return True, pv, score
    me = board.turn
    if score.pov(me).is_mate() and score.pov(me).mate() > 0:
        second = infos[1]["score"].pov(me)
        # Two different mates are fine (the app accepts any mating move), but a
        # much slower mate as runner-up still means the first move matters.
        return not (second.is_mate() and second.mate() > 0 and second.mate() <= score.pov(me).mate() + 1), pv, score
    gap = win_pct(cp_of(score, me)) - win_pct(cp_of(infos[1]["score"], me))
    return gap >= min_gap, pv, score


def find_moments(engine, game, plies, final_board, args):
    """Pick key moment indices k (position after ply k-1 is the puzzle start)."""
    moments = []
    n = len(plies)
    # FINISHER: earliest point where the game's winner had a forced mate that the game then played out.
    if final_board.is_checkmate():
        winner = not final_board.turn
        for k in range(1, n):
            board_k, _, info_k = plies[k]
            if board_k.turn != winner:
                continue
            s = info_k["score"].pov(winner)
            remaining = n - k
            if s.is_mate() and 0 < s.mate() <= args.max_mate and remaining % 2 == 1 and remaining <= 2 * args.max_mate - 1:
                moments.append({"k": k, "kind": "finisher", "mate": (remaining + 1) // 2, "solution": [m for _, m, _ in plies[k:]]})
                break
    # SWINGS: the move at ply k-1 drops the mover's win chance a lot.
    for k in range(max(1, args.min_ply), n):
        before, move, info_before = plies[k - 1]
        after, _, info_after = plies[k]
        mover = before.turn
        drop = win_pct(cp_of(info_before["score"], mover)) - win_pct(cp_of(info_after["score"], mover))
        punisher_wp = win_pct(cp_of(info_after["score"], after.turn))
        if drop >= args.min_swing and punisher_wp >= 70 and not after.is_game_over():
            moments.append({"k": k, "kind": "swing", "drop": round(drop, 1)})
    # Prefer finishers, then biggest swings; keep them apart so clips don't overlap.
    moments.sort(key=lambda m: (m["kind"] != "finisher", -m.get("drop", 0)))
    chosen = []
    for m in moments:
        if all(abs(m["k"] - c["k"]) >= 6 for c in chosen):
            chosen.append(m)
        if len(chosen) >= args.per_game:
            break
    return sorted(chosen, key=lambda m: m["k"])


def build_clip(engine, game, plies, moment, args) -> dict | None:
    h = game.headers
    k = moment["k"]
    pre_board, mistake, _ = plies[k - 1]          # puzzle FEN = before the "mistake"
    puzzle_board = pre_board.copy(); puzzle_board.push(mistake)
    solver = puzzle_board.turn
    deep = chess.engine.Limit(time=args.deep_time)

    played_next = plies[k][1] if k < len(plies) else None
    if moment["kind"] == "finisher":
        solution = moment["solution"]
        mate_n = moment["mate"]
    else:
        unique, pv, score = is_unique_best(engine, puzzle_board, deep, args.min_gap)
        if not unique or not pv:
            return None
        s = score.pov(solver)
        if s.is_mate() and 0 < s.mate() <= args.max_mate:
            mate_n = s.mate()
            solution = pv[: 2 * mate_n - 1]
            if len(solution) != 2 * mate_n - 1:
                return None
        else:
            mate_n = 0
            solution = pv[:1]

    start_idx = max(0, k - 1 - args.intro)
    start_board = plies[start_idx][0]
    intro_moves = [plies[i][1] for i in range(start_idx, k - 1)]

    white, black = h.get("White", "?"), h.get("Black", "?")
    year = (h.get("Date", "????")[:4]).replace("?", "") or "?"
    event = h.get("Event", "")
    nickname = h.get("Nickname") or h.get("Opening", "")
    winner_name = surname(white if solver == chess.WHITE else black)
    loser_name = surname(black if solver == chess.WHITE else white)
    sol_text = san_line(puzzle_board, solution)
    matches_game = played_next == solution[0]
    first_label = move_label(puzzle_board, solution[0])

    theme = f"Mate in {mate_n}" if mate_n else "Winning move"
    prompt = f"{colour(solver)} to play. " + (f"Mate in {mate_n}." if mate_n else "Find the winning move.")
    if moment["kind"] == "finisher":
        hook = f"{winner_name} found a mate in {mate_n} here. Can you?"
        puzzle_caption = f"After {move_label(pre_board, mistake)}, {winner_name} has a forced mate."
    else:
        hook = "One move changes everything. Watch closely."
        puzzle_caption = f"{move_label(pre_board, mistake)}? {loser_name} slips. Your move."
    outro = f"{sol_text}" + (" Checkmate!" if mate_n else "") + (
        f" Exactly what {winner_name} played." if matches_game else
        f" In the game {winner_name} played {move_label(puzzle_board, played_next)} instead." if played_next else "")

    intro = []
    b = start_board.copy()
    for i, m in enumerate(intro_moves):
        step = {"move": m.uci()}
        if i == 0:
            step["caption"] = f"{white} vs {black}" + (f", {event}" if event else "") + (f" {year}" if year != "?" else "")
        elif i == len(intro_moves) - 1:
            step["caption"] = "Here comes the critical moment..."
        intro.append(step)
        b.push(m)

    gid = hashlib.sha1(f"{white}|{black}|{h.get('Date')}|{h.get('Round', '')}".encode()).hexdigest()[:8]
    return {
        "id": f"{gid}-{k}",
        "title": nickname or f"{surname(white)} vs {surname(black)}",
        "hook": hook,
        "theme": theme,
        "white": white, "black": black, "event": event, "year": year, "result": h.get("Result", ""),
        "startFen": start_board.fen(),
        "intro": intro,
        "puzzle": {"moves": [mistake.uci()] + [m.uci() for m in solution], "caption": puzzle_caption, "prompt": prompt},
        "outro": outro,
        "solvedArrows": [{"from": solution[0].uci()[:2], "to": solution[0].uci()[2:4], "color": "green"}],
        "status": "draft",
        "_facts": {  # kept for the reviewer / LLM; stripped from the app export
            "kind": moment["kind"], "swing": moment.get("drop"), "mateIn": mate_n,
            "introSan": san_line(start_board, intro_moves), "mistakeSan": move_label(pre_board, mistake),
            "solutionSan": sol_text, "gameContinuation": move_label(puzzle_board, played_next) if played_next else None,
            "matchesGame": matches_game, "solver": colour(solver), "winner": winner_name, "loser": loser_name,
        },
    }


# ---------------------------------------------------------------- optional LLM captions

LLM_PROMPT = """You write captions for short animated chess clips in a TikTok-style learning app.
The viewer watches a few moves, the clip pauses, and they must find the winning move.

Facts about this clip (the ONLY facts you may state about the game; do not invent
quotes, ratings, dates or backstory; you may name a widely known nickname of the game
only if it is given below):
{facts}

Write JSON with exactly these keys:
  "title": short card title, max 40 chars
  "hook": opening line shown before it plays, max 70 chars, makes people want to watch
  "introCaptions": list of {{"index": <intro move index>, "caption": <max 70 chars>}} for 1-3 intro moves (index 0..{last_intro})
  "puzzleCaption": shown when the clip pauses, max 80 chars, must not reveal the answer
  "prompt": e.g. "White to play. Mate in 2." (max 40 chars)
  "outro": shown after solving, max 140 chars; explain WHY the move works in plain words a beginner understands; mention the solution moves in SAN
Plain, punchy, no hashtags, no emojis. Output only the JSON."""


def llm_captions(clip: dict, model: str) -> None:
    try:
        import anthropic
    except ImportError:
        sys.exit("pip install anthropic  (or run without --llm)")
    client = anthropic.Anthropic()
    facts = {k: clip[k] for k in ("white", "black", "event", "year", "result")} | clip["_facts"]
    if clip["title"] and "vs" not in clip["title"]:
        facts["nickname"] = clip["title"]
    msg = client.messages.create(
        model=model, max_tokens=800,
        messages=[{"role": "user", "content": LLM_PROMPT.format(facts=json.dumps(facts, indent=2), last_intro=len(clip["intro"]) - 1)}],
    )
    text = "".join(b.text for b in msg.content if b.type == "text")
    data = json.loads(re.search(r"\{.*\}", text, re.S).group(0))
    clip["title"] = data.get("title", clip["title"])[:60]
    clip["hook"] = data.get("hook", clip["hook"])
    clip["puzzle"]["caption"] = data.get("puzzleCaption", clip["puzzle"]["caption"])
    clip["puzzle"]["prompt"] = data.get("prompt", clip["puzzle"]["prompt"])
    clip["outro"] = data.get("outro", clip["outro"])
    for step in clip["intro"]:
        step.pop("caption", None)
    for c in data.get("introCaptions", []):
        i = int(c.get("index", -1))
        if 0 <= i < len(clip["intro"]):
            clip["intro"][i]["caption"] = c["caption"]
    clip["_facts"]["captionsBy"] = model


# ---------------------------------------------------------------- main

def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("pgn", type=Path)
    ap.add_argument("--stockfish")
    ap.add_argument("--time", type=float, default=0.15, help="seconds per position for the first pass")
    ap.add_argument("--deep-time", type=float, default=1.0, help="seconds for checking a candidate moment")
    ap.add_argument("--min-swing", type=float, default=25, help="win-chance drop (0-100) that counts as a big mistake")
    ap.add_argument("--min-gap", type=float, default=15, help="how much better the best reply must be than the 2nd best")
    ap.add_argument("--max-mate", type=int, default=4, help="longest mate to turn into a clip")
    ap.add_argument("--intro", type=int, default=6, help="plies shown before the pause")
    ap.add_argument("--min-ply", type=int, default=8, help="ignore swings before this ply (opening noise)")
    ap.add_argument("--per-game", type=int, default=2)
    ap.add_argument("--max-games", type=int, default=0)
    ap.add_argument("--min-elo", type=int, default=0, help="skip games where either player is below this")
    ap.add_argument("--llm", action="store_true", help="draft captions with Claude (needs ANTHROPIC_API_KEY)")
    ap.add_argument("--model", default="claude-sonnet-5-5")
    ap.add_argument("-o", "--out", type=Path, default=DRAFTS)
    args = ap.parse_args()

    existing = json.loads(args.out.read_text()) if args.out.exists() else []
    by_id = {c["id"]: c for c in existing}
    engine = chess.engine.SimpleEngine.popen_uci(find_stockfish(args.stockfish))
    limit = chess.engine.Limit(time=args.time)
    made = games = 0
    try:
        with args.pgn.open(encoding="utf-8", errors="replace") as fh:
            while (game := chess.pgn.read_game(fh)) is not None:
                if args.max_games and games >= args.max_games:
                    break
                h = game.headers
                if args.min_elo and min(int(h.get("WhiteElo", 0) or 0), int(h.get("BlackElo", 0) or 0)) < args.min_elo:
                    continue
                games += 1
                print(f"[{games}] {h.get('White')} vs {h.get('Black')} ...", file=sys.stderr)
                plies, final = analyse_game(engine, game, limit)
                for m in find_moments(engine, game, plies, final, args):
                    clip = build_clip(engine, game, plies, m, args)
                    if not clip:
                        continue
                    if clip["id"] in by_id and by_id[clip["id"]]["status"] != "draft":
                        print(f"    skip {clip['id']} (already {by_id[clip['id']]['status']})", file=sys.stderr)
                        continue
                    if args.llm:
                        try:
                            llm_captions(clip, args.model)
                        except Exception as e:  # keep the template captions
                            print(f"    LLM captions failed ({e}); using templates", file=sys.stderr)
                    by_id[clip["id"]] = clip
                    made += 1
                    print(f"    + {clip['id']}: {clip['theme']} ({clip['_facts']['kind']}) {clip['_facts']['solutionSan']}", file=sys.stderr)
    finally:
        engine.quit()
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(list(by_id.values()), indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"{made} clip drafts from {games} games -> {args.out}\nNext: python scripts/review_clips.py")


if __name__ == "__main__":
    main()
