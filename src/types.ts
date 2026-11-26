import type { BoardSettings } from './theme'
export type Category = 'For You' | 'Following' | 'Trending' | 'Learning' | 'Entertainment' | 'Puzzles'
export type User = { id: string; username: string; name: string; avatar: string; bio: string; rating: number; followers: number; following: number }
export type Comment = { id: string; userId: string; text: string; createdAt: string }
export type Post = { id: string; creatorId: string; caption: string; hashtags: string[]; category: Category; likes: number; saves: number; comments: Comment[]; createdAt: string; gradient: string; board?: { fen: string; prompt: string } }
/**
 * A Lichess-format puzzle. `fen` is the position BEFORE the opponent's move;
 * `moves[0]` is that opponent move (played automatically), then the player and
 * opponent alternate. All moves are UCI, e.g. "e2e4" or "e7e8q".
 */
export type Puzzle = {
  id: string; fen: string; moves: string[]; rating: number; themes: string[]
  theme: string; title: string; explanation: string
  difficulty: 'Beginner' | 'Improver' | 'Intermediate' | 'Advanced' | 'Expert'
  points: number; popularity?: number; plays?: number; gameUrl?: string; openingTags?: string[]
}
export type AppState = { liked: string[]; saved: string[]; following: string[]; comments: Record<string, Comment[]>; createdPosts: Post[]; onboarded: boolean; username: string; notifications: boolean; solved: string[]; score: number; board: BoardSettings
  /** Elo-style puzzle rating; see curriculum.ts */
  puzzleRating: number
  /** First-attempt outcome per puzzle id. Only first attempts move the rating. */
  attempts: Record<string, 'win' | 'loss'>
  ratingHistory: number[]
  clipsSolved: string[]
}

export type ClipArrow = { from: string; to: string; color?: 'green' | 'red' | 'blue' | 'yellow' }
export type ClipStep = { move: string; caption?: string; arrows?: ClipArrow[] }
/**
 * An animated "clip" built from a real game by scripts/find_clips.py.
 * The app plays `intro` from `startFen`, then pauses: `puzzle.moves` is in
 * Lichess format (moves[0] = the mistake, played automatically; then the user
 * finds the punishment). No video files involved.
 */
export type Clip = {
  id: string; title: string; hook: string; theme: string
  white: string; black: string; event: string; year: string; result?: string
  startFen: string
  intro: ClipStep[]
  puzzle: { moves: string[]; caption: string; prompt: string }
  outro: string
  solvedArrows?: ClipArrow[]
  status: 'draft' | 'approved' | 'rejected'
}
