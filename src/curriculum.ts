/**
 * THE CURRICULUM. This is the file to edit when designing what the app teaches.
 *
 * A track is a themed course: every puzzle tagged with any of `themes` joins it,
 * and the track serves them easiest-first, so each one is slightly harder.
 * Theme tags are Lichess's (https://lichess.org/training/themes).
 * Order matters: tracks are shown in this order within each stage.
 */
import type { Puzzle } from './types'

export type Track = {
  id: string
  title: string
  stage: 'Foundations' | 'Tactics' | 'Checkmate patterns' | 'Calculation' | 'Endgames'
  blurb: string
  themes: string[]
}

export const TRACKS: Track[] = [
  { id: 'mate-in-1', stage: 'Foundations', title: 'Mate in one', themes: ['mateIn1'], blurb: 'Check every check. One of them ends the game.' },
  { id: 'hanging', stage: 'Foundations', title: 'Free pieces', themes: ['hangingPiece', 'trappedPiece'], blurb: 'Spot what is undefended or has nowhere to go.' },
  { id: 'back-rank', stage: 'Foundations', title: 'Back-rank mates', themes: ['backRankMate'], blurb: 'A king boxed in by its own pawns is a target.' },

  { id: 'forks', stage: 'Tactics', title: 'Forks', themes: ['fork'], blurb: 'Attack two things at once.' },
  { id: 'pins', stage: 'Tactics', title: 'Pins', themes: ['pin'], blurb: 'Freeze a piece in front of something bigger.' },
  { id: 'skewers', stage: 'Tactics', title: 'Skewers', themes: ['skewer'], blurb: 'Hit the big piece, win the one behind it.' },
  { id: 'discovered', stage: 'Tactics', title: 'Discovered attacks', themes: ['discoveredAttack', 'doubleCheck'], blurb: 'Move one piece to unleash another.' },
  { id: 'deflection', stage: 'Tactics', title: 'Deflection & decoys', themes: ['deflection', 'attraction', 'clearance', 'interference'], blurb: 'Drag defenders where they don\'t belong.' },
  { id: 'sacrifices', stage: 'Tactics', title: 'Sacrifices', themes: ['sacrifice'], blurb: 'Give something up to get more back.' },

  { id: 'smothered', stage: 'Checkmate patterns', title: 'Smothered mate', themes: ['smotheredMate'], blurb: 'The knight\'s favourite trick.' },
  { id: 'patterns', stage: 'Checkmate patterns', title: 'Classic mating nets', themes: ['anastasiaMate', 'arabianMate', 'bodenMate', 'doubleBishopMate', 'dovetailMate', 'hookMate', 'pillsburysMate', 'epauletteMate', 'cornerMate', 'killBoxMate', 'vukovicMate'], blurb: 'Named patterns every strong player knows.' },

  { id: 'mate-in-2', stage: 'Calculation', title: 'Mate in two', themes: ['mateIn2'], blurb: 'Force the reply, then finish.' },
  { id: 'mate-in-3', stage: 'Calculation', title: 'Mate in three+', themes: ['mateIn3', 'mateIn4', 'mateIn5'], blurb: 'See the whole forcing line.' },
  { id: 'quiet', stage: 'Calculation', title: 'Quiet moves', themes: ['quietMove', 'defensiveMove'], blurb: 'Sometimes the best move isn\'t a check or capture.' },

  { id: 'pawn-endgames', stage: 'Endgames', title: 'Pawn endgames', themes: ['pawnEndgame', 'advancedPawn', 'promotion'], blurb: 'Every tempo counts.' },
  { id: 'rook-endgames', stage: 'Endgames', title: 'Rook endgames', themes: ['rookEndgame', 'queenRookEndgame'], blurb: 'The most common endgame there is.' },
]

export type BuiltTrack = Track & { puzzles: Puzzle[] }

/** Attach puzzles to tracks, easiest first. Tracks with no puzzles are dropped. */
export function buildTracks(puzzles: Puzzle[]): BuiltTrack[] {
  return TRACKS
    .map(t => ({ ...t, puzzles: puzzles.filter(p => p.themes.some(th => t.themes.includes(th))).sort((a, b) => a.rating - b.rating) }))
    .filter(t => t.puzzles.length > 0)
}

/* ---------- Puzzle rating (Elo-style, like a simplified Lichess puzzle rating) ---------- */

/** Starting rating from the onboarding "playing level" answer. */
export const STARTING_RATING: Record<string, number> = {
  'Curious beginner': 800, 'Club player': 1200, 'Competitive player': 1600, 'Master level': 2000,
}

/**
 * Win = solved first time with no mistakes, hints or reveals. Anything else is a loss.
 * K is high for the first puzzles so a new user's rating finds its level quickly.
 */
export function updateRating(rating: number, puzzleRating: number, win: boolean, played: number) {
  const k = played < 10 ? 60 : played < 30 ? 36 : 20
  const expected = 1 / (1 + 10 ** ((puzzleRating - rating) / 400))
  return Math.max(100, Math.round(rating + k * ((win ? 1 : 0) - expected)))
}

/** How far above the user's rating to aim: a little stretch keeps it challenging. */
const STRETCH = 50

/**
 * Pick the next puzzle for someone at `rating`: closest to rating + STRETCH,
 * avoiding ones already seen and avoiding the same theme twice in a row.
 */
export function pickNext(puzzles: Puzzle[], rating: number, exclude: Set<string>, prevTheme?: string) {
  let best: Puzzle | undefined, bestScore = Infinity
  for (const p of puzzles) {
    if (exclude.has(p.id)) continue
    const score = Math.abs(p.rating - (rating + STRETCH)) + (p.theme === prevTheme ? 150 : 0)
    if (score < bestScore) { best = p; bestScore = score }
  }
  return best
}

export function pickMany(puzzles: Puzzle[], rating: number, exclude: Set<string>, n: number, prevTheme?: string) {
  const out: Puzzle[] = [], seen = new Set(exclude)
  for (let i = 0; i < n; i++) {
    const p = pickNext(puzzles, rating, seen, out[out.length - 1]?.theme ?? prevTheme)
    if (!p) break
    out.push(p); seen.add(p.id)
  }
  return out
}
