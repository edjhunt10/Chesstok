import { Chess, type Move, type Square } from 'chess.js'

/** "e7e8q" -> { from: 'e7', to: 'e8', promotion: 'q' } */
export const toMove = (uci: string) => ({ from: uci.slice(0, 2) as Square, to: uci.slice(2, 4) as Square, promotion: uci[4] as 'q' | 'r' | 'b' | 'n' | undefined })
export const moveUci = (m: Move) => `${m.from}${m.to}${m.promotion ?? ''}`

/** The position after playing UCI moves from a FEN. */
export function replay(fen: string, played: string[]) {
  const g = new Chess(fen)
  for (const uci of played) g.move(toMove(uci))
  return g
}
