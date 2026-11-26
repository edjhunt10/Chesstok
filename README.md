# ChessTok

A TikTok-style chess learning app: a scrolling feed of real puzzles and animated game clips,
themed learning tracks, and a puzzle rating that adapts what you're served.

## Run the app

```bash
npm install
npm run dev        # http://localhost:5173
```

## Where things live

| What | File |
|---|---|
| **The curriculum** (tracks, order, starting ratings, rating maths) | `src/curriculum.ts` |
| Puzzles shown in the app | `public/content/puzzles.json` |
| Clips shown in the app (approved only) | `public/content/clips.json` |
| Clip drafts waiting for review | `content/drafts/clips.json` |
| Source games for clips | `content/games/*.pgn` |
| Board colours and piece sets | `src/theme.ts`, `public/pieces/` (see CREDITS.md) |

Progress (rating, solved puzzles, settings) is stored in the browser's localStorage for now.

## Content pipeline (Python)

```bash
pip install chess zstandard openpyxl cairosvg pillow anthropic
```
You also need **Stockfish** (stockfishchess.org/download) for clips and **ffmpeg** for videos.

### 1. Puzzles
```bash
# Full Lichess puzzle DB (download lichess_db_puzzle.csv.zst from database.lichess.org)
python scripts/import_puzzles.py lichess_db_puzzle.csv.zst
```

### 2. Clips from games
```bash
python scripts/find_clips.py content/games/classics.pgn           # template captions
python scripts/find_clips.py my_games.pgn --llm                   # Claude drafts captions (needs ANTHROPIC_API_KEY)
python scripts/find_clips.py lichess_games.pgn --max-games 300 --min-elo 2200
```
Stockfish flags big mistakes ("swings") and game-ending forced mates ("finishers").
Every clip is saved as a **draft**.

### 3. Human review (nothing is published without this)
```bash
python scripts/review_clips.py           # approve / reject / edit captions, one by one
python scripts/review_clips.py --list
```
Approved clips are written to `public/content/clips.json` and appear in the feed.

### 4. Marketing videos (optional)
```bash
python scripts/render_clip.py --all      # renders/<id>.mp4, 1080x1920, ~30s
```
The app never uses these; it animates clips live from the JSON.

## Licences
- Lichess puzzle and game databases: CC0.
- Piece sets: see `public/pieces/CREDITS.md` (commercial-use sets only).
- Stockfish is GPL. It runs only in the offline scripts and is never shipped in the app.
- Classic games in `content/games/` are 1750-1956 games; chess moves aren't copyrightable.
