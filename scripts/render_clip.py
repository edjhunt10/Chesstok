"""
Render a clip spec to a vertical 1080x1920 MP4 for TikTok / Reels / Shorts.

The app never uses these videos; it animates clips live from the JSON. This is
only for marketing on other platforms, and it reuses exactly the same clip spec.

Video structure: hook -> intro moves -> the mistake -> "YOUR MOVE" countdown
-> the solution (with an arrow) -> outro -> end card.

Usage:
  pip install chess cairosvg pillow      (and ffmpeg on your PATH)
  python scripts/render_clip.py 840eda89-30            # one clip by id
  python scripts/render_clip.py --all                  # every approved clip
  python scripts/render_clip.py 840eda89-30 --pieces public/pieces/merida --board brown
Output goes to renders/<id>.mp4
"""

from __future__ import annotations

import argparse
import io
import json
import shutil
import subprocess
import sys
import tempfile
from functools import lru_cache
from pathlib import Path

import cairosvg
import chess
import chess.svg
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
W, H, FPS = 1080, 1920, 30
BOARD_PX, BOARD_Y = 1000, 430
BOARD_X = (W - BOARD_PX) // 2
SQ = BOARD_PX // 8
BG, ACCENT, TEXT, MUTED = (11, 14, 17), (217, 243, 109), (244, 242, 235), (150, 160, 157)
BOARDS = {  # same presets as src/theme.ts
    "green": ("#ebecd0", "#739552", "#f5f682", "#b9ca43"), "brown": ("#f0d9b5", "#b58863", "#cdd26a", "#aaa23a"),
    "blue": ("#dee3e6", "#8ca2ad", "#c3d887", "#92b166"), "sage": ("#e9e2d1", "#7a977c", "#e2f0a0", "#a9c46a"),
}


def font(size: int, bold: bool = True) -> ImageFont.FreeTypeFont:
    for name in (["DejaVuSans-Bold.ttf", "Arial Bold.ttf", "arialbd.ttf"] if bold else ["DejaVuSans.ttf", "Arial.ttf", "arial.ttf"]):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    for p in Path("/usr/share/fonts").rglob("DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf"):
        return ImageFont.truetype(str(p), size)
    return ImageFont.load_default()


def wrap(draw: ImageDraw.ImageDraw, text: str, f, width: int) -> list[str]:
    lines, cur = [], ""
    for word in text.split():
        trial = f"{cur} {word}".strip()
        if draw.textlength(trial, font=f) <= width:
            cur = trial
        else:
            lines.append(cur); cur = word
    return lines + ([cur] if cur else [])


class Renderer:
    def __init__(self, clip: dict, pieces_dir: Path | None, board_theme: str):
        self.clip = clip
        light, dark, last_l, last_d = BOARDS[board_theme]
        self.colors = {"square light": light, "square dark": dark, "square light lastmove": last_l, "square dark lastmove": last_d}
        self.pieces_dir = pieces_dir
        b = chess.Board(clip["startFen"])
        for s in clip["intro"]:
            b.push_uci(s["move"])
        self.flip = b.turn == chess.WHITE   # the mistake-maker is to move; viewer plays the other side

    # -- drawing primitives
    def board_img(self, board: chess.Board, lastmove=None, arrows=(), hide: chess.Square | None = None) -> Image.Image:
        b = board.copy()
        if hide is not None:
            b.remove_piece_at(hide)
        if self.pieces_dir:  # draw squares with python-chess, pieces from our SVG set
            empty = chess.Board(None)
            img = self._svg(chess.svg.board(empty, size=BOARD_PX, coordinates=False, lastmove=lastmove, colors=self.colors, flipped=self.flip, arrows=[]))
            for sq, pc in b.piece_map().items():
                img.alpha_composite(self.piece_img(pc), self.sq_xy(sq))
            if arrows:
                over = self._svg(chess.svg.board(chess.Board(None), size=BOARD_PX, coordinates=False, flipped=self.flip, arrows=arrows,
                                                 colors={"square light": "#0000", "square dark": "#0000"}))
                img.alpha_composite(over)
            return img
        return self._svg(chess.svg.board(b, size=BOARD_PX, coordinates=False, lastmove=lastmove, arrows=arrows, colors=self.colors, flipped=self.flip))

    @staticmethod
    def _svg(svg: str) -> Image.Image:
        return Image.open(io.BytesIO(cairosvg.svg2png(bytestring=svg.encode()))).convert("RGBA")

    @lru_cache(maxsize=32)
    def piece_img(self, piece: chess.Piece) -> Image.Image:
        if self.pieces_dir:
            svg = (self.pieces_dir / f"{'w' if piece.color else 'b'}{piece.symbol().upper()}.svg").read_bytes()
            return Image.open(io.BytesIO(cairosvg.svg2png(bytestring=svg, output_width=SQ, output_height=SQ))).convert("RGBA")
        return self._svg(chess.svg.piece(piece, size=SQ))

    def sq_xy(self, sq: chess.Square) -> tuple[int, int]:
        f, r = chess.square_file(sq), chess.square_rank(sq)
        return ((7 - f) * SQ, r * SQ) if self.flip else (f * SQ, (7 - r) * SQ)

    def frame(self, board_img: Image.Image, caption: str, big: str | None = None, caption_color=TEXT) -> Image.Image:
        c = self.clip
        img = Image.new("RGBA", (W, H), BG + (255,))
        d = ImageDraw.Draw(img)
        d.text((W // 2, 150), c["title"], font=font(58), fill=ACCENT, anchor="mm")
        d.text((W // 2, 225), f"{c['white']} vs {c['black']}".replace(" / ", " & "), font=font(32, False), fill=MUTED, anchor="mm")
        d.text((W // 2, 275), f"{c['event']} {c['year']}".strip(), font=font(30, False), fill=MUTED, anchor="mm")
        img.alpha_composite(board_img, (BOARD_X, BOARD_Y))
        if big:  # "YOUR MOVE" banner over the board
            ov = Image.new("RGBA", (BOARD_PX, 220), (11, 14, 17, 215))
            img.alpha_composite(ov, (BOARD_X, BOARD_Y + BOARD_PX // 2 - 110))
            d.text((W // 2, BOARD_Y + BOARD_PX // 2), big, font=font(96), fill=ACCENT, anchor="mm")
        f = font(52)
        lines = wrap(d, caption, f, W - 120)[:4]
        y = BOARD_Y + BOARD_PX + 70
        for line in lines:
            d.text((W // 2, y), line, font=f, fill=caption_color, anchor="mt"); y += 66
        d.text((W // 2, H - 90), "♞ ChessTok  ·  solve it yourself in the app", font=font(30, False), fill=MUTED, anchor="mm")
        return img

    # -- sequences
    def slide(self, board: chess.Board, move: chess.Move, caption: str, frames: int = 8) -> list[Image.Image]:
        """Animate a piece gliding from its square to the target."""
        base = self.board_img(board, hide=move.from_square)
        pc = self.piece_img(board.piece_at(move.from_square))
        (x0, y0), (x1, y1) = self.sq_xy(move.from_square), self.sq_xy(move.to_square)
        out = []
        for i in range(1, frames + 1):
            t = i / frames
            t = t * t * (3 - 2 * t)  # ease in-out
            img = base.copy()
            img.alpha_composite(pc, (round(x0 + (x1 - x0) * t), round(y0 + (y1 - y0) * t)))
            out.append(self.frame(img, caption))
        return out

    def build(self) -> list[tuple[Image.Image, float]]:
        c, seq = self.clip, []
        board = chess.Board(c["startFen"])
        hold = lambda img, secs: seq.append((img, secs))  # noqa: E731
        hold(self.frame(self.board_img(board), c["hook"]), 2.6)
        caption = c["hook"]
        for step in c["intro"]:
            move = chess.Move.from_uci(step["move"])
            caption = step.get("caption", caption)
            for f in self.slide(board, move, caption):
                hold(f, 1 / FPS)
            board.push(move)
            hold(self.frame(self.board_img(board, lastmove=move), caption), 1.5 if step.get("caption") else 0.9)
        moves = [chess.Move.from_uci(u) for u in c["puzzle"]["moves"]]
        for f in self.slide(board, moves[0], c["puzzle"]["caption"]):
            hold(f, 1 / FPS)
        board.push(moves[0])
        still = self.board_img(board, lastmove=moves[0])
        hold(self.frame(still, c["puzzle"]["caption"]), 2.6)
        for n in ("3", "2", "1"):
            hold(self.frame(still, c["puzzle"]["prompt"], big=f"YOUR MOVE  {n}"), 1.0)
        first = moves[1]
        arrow = [chess.svg.Arrow(first.from_square, first.to_square, color="#15781bcc")]
        hold(self.frame(self.board_img(board, lastmove=moves[0], arrows=arrow), c["puzzle"]["prompt"], caption_color=ACCENT), 1.4)
        for m in moves[1:]:
            for f in self.slide(board, m, c["outro"]):
                hold(f, 1 / FPS)
            board.push(m)
            hold(self.frame(self.board_img(board, lastmove=m), c["outro"], caption_color=ACCENT), 1.0)
        hold(self.frame(self.board_img(board, lastmove=moves[-1]), c["outro"], caption_color=ACCENT), 3.5)
        end = Image.new("RGBA", (W, H), BG + (255,))
        d = ImageDraw.Draw(end)
        d.text((W // 2, H // 2 - 60), "Could you find it?", font=font(78), fill=TEXT, anchor="mm")
        d.text((W // 2, H // 2 + 50), "More puzzles on ChessTok", font=font(48, False), fill=ACCENT, anchor="mm")
        hold(end, 2.2)
        return seq


def render(clip: dict, out: Path, pieces: Path | None, board: str) -> None:
    if not shutil.which("ffmpeg"):
        sys.exit("ffmpeg not found on PATH (https://ffmpeg.org/download.html)")
    seq = Renderer(clip, pieces, board).build()
    with tempfile.TemporaryDirectory() as tmp:
        tmpd = Path(tmp)
        lines = []
        for i, (img, secs) in enumerate(seq):
            p = tmpd / f"f{i:05d}.png"
            img.convert("RGB").save(p, compress_level=1)
            lines += [f"file '{p.as_posix()}'", f"duration {secs:.4f}"]
        lines.append(f"file '{(tmpd / f'f{len(seq) - 1:05d}.png').as_posix()}'")  # concat demuxer needs the last file twice
        (tmpd / "list.txt").write_text("\n".join(lines))
        out.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", str(tmpd / "list.txt"),
                        "-vf", f"fps={FPS},format=yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
                        "-movflags", "+faststart", str(out)], check=True)
    print(f"Wrote {out.relative_to(ROOT) if out.is_relative_to(ROOT) else out}  ({sum(s for _, s in seq):.1f}s)")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("ids", nargs="*")
    ap.add_argument("--all", action="store_true", help="render every approved clip")
    ap.add_argument("--source", type=Path, default=ROOT / "public" / "content" / "clips.json")
    ap.add_argument("--pieces", type=Path, default=ROOT / "public" / "pieces" / "cburnett", help="folder of wK.svg etc.; 'none' = python-chess default")
    ap.add_argument("--board", default="green", choices=BOARDS)
    ap.add_argument("--out", type=Path, default=ROOT / "renders")
    args = ap.parse_args()
    clips = json.loads(args.source.read_text(encoding="utf-8"))
    chosen = clips if args.all else [c for c in clips if c["id"] in args.ids]
    if not chosen:
        sys.exit("No matching clips. Pass clip ids (see scripts/review_clips.py --list) or --all.")
    pieces = None if str(args.pieces) == "none" else args.pieces
    for c in chosen:
        render(c, args.out / f"{c['id']}.mp4", pieces, args.board)


if __name__ == "__main__":
    main()
