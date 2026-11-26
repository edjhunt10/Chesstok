import { useEffect, useMemo, useRef, useState } from 'react'
import { Chess, type Move, type Square } from 'chess.js'
import { FlipHorizontal, RotateCcw, Lightbulb, Eye } from 'lucide-react'
import { pieceUrl, useBoardTheme } from './theme'
import { moveUci, replay } from './chess-utils'

const START = new Chess().fen()
const OPPONENT_DELAY = 550

/** clean = solved with no wrong moves, hints or reveals. */
export type SolveResult = { clean: boolean }
export type Arrow = { from: string; to: string; color?: 'green' | 'red' | 'blue' | 'yellow' }

type Uci = string

/* ------------------------------------------------------------------ */
/* BoardGrid: just draws a position. Used by ChessBoard and ClipPlayer. */
/* ------------------------------------------------------------------ */

const ARROW_COLORS = { green: '#15781bcc', red: '#c33a3acc', blue: '#2f6fd1cc', yellow: '#e0a91bcc' }

type GridProps = {
  game: Chess
  orientBlack: boolean
  compact?: boolean
  selected?: Square | null
  hint?: Square | null
  lastMove?: Uci | null
  highlight?: string[]
  arrows?: Arrow[]
  onSquare?: (sq: Square) => void
}

export function BoardGrid({ game, orientBlack, compact, selected, hint, lastMove, highlight = [], arrows = [], onSquare }: GridProps) {
  const theme = useBoardTheme()
  const squares = useMemo(() => {
    const files = orientBlack ? ['h','g','f','e','d','c','b','a'] : ['a','b','c','d','e','f','g','h']
    const ranks = orientBlack ? [1,2,3,4,5,6,7,8] : [8,7,6,5,4,3,2,1]
    return ranks.flatMap(rank => files.map(file => `${file}${rank}` as Square))
  }, [orientBlack])
  // Square centre in an 8x8 viewBox, for drawing arrows.
  const centre = (sq: string) => {
    const f = sq.charCodeAt(0) - 97, r = +sq[1]
    return [(orientBlack ? 7 - f : f) + 0.5, (orientBlack ? r - 1 : 8 - r) + 0.5]
  }
  return <div className="board" aria-label="Chessboard">
    {squares.map((square, i) => {
      const piece = game.get(square)
      const cls = ['square', (Math.floor(i / 8) + i) % 2 ? 'dark' : 'light',
        selected === square && 'selected', hint === square && 'hint', highlight.includes(square) && 'marked',
        theme.highlights && lastMove && (lastMove.slice(0, 2) === square || lastMove.slice(2, 4) === square) && 'last'].filter(Boolean).join(' ')
      return <button key={square} onClick={() => onSquare?.(square)} tabIndex={onSquare ? 0 : -1} className={cls} aria-label={`${square}${piece ? ` ${piece.color === 'w' ? 'white' : 'black'} ${piece.type}` : ''}`}>
        {piece && <img className="piece" src={pieceUrl(theme.pieces, piece.color, piece.type)} alt="" draggable={false}/>}
        {theme.coords && !compact && i % 8 === 0 && <i className="rank">{square[1]}</i>}{theme.coords && !compact && i >= 56 && <i className="file">{square[0]}</i>}
      </button>
    })}
    {arrows.length > 0 && <svg className="arrows" viewBox="0 0 8 8" aria-hidden="true">
      <defs>{Object.entries(ARROW_COLORS).map(([k, c]) => <marker key={k} id={`ah-${k}`} markerWidth="3" markerHeight="3" refX="1.6" refY="1.5" orient="auto"><path d="M0,0 L3,1.5 L0,3 z" fill={c}/></marker>)}</defs>
      {arrows.map((a, i) => {
        const [x1, y1] = centre(a.from), [x2, y2] = centre(a.to)
        const len = Math.hypot(x2 - x1, y2 - y1), k = (len - 0.45) / len
        const c = a.color ?? 'green'
        return <line key={i} x1={x1} y1={y1} x2={x1 + (x2 - x1) * k} y2={y1 + (y2 - y1) * k} stroke={ARROW_COLORS[c]} strokeWidth="0.17" strokeLinecap="round" markerEnd={`url(#ah-${c})`}/>
      })}
    </svg>}
  </div>
}

/* ------------------------------------------------------------------ */
/* ChessBoard: interactive board, free play or Lichess-format puzzle.  */
/* ------------------------------------------------------------------ */

type Props = {
  fen?: string
  /**
   * Puzzle line in UCI, Lichess format: moves[0] is the opponent's move and is
   * played automatically, then the player and opponent alternate.
   * Leave empty for free play.
   */
  moves?: string[]
  compact?: boolean
  /** Show the move list under the board (default true, ignored when compact). */
  showMoves?: boolean
  title?: string
  /** Text shown once it's the player's turn. Defaults to "White to play. Find the best move." */
  prompt?: string
  /** Arrows to draw once the puzzle is solved (e.g. to explain the idea). */
  solvedArrows?: Arrow[]
  onSolved?: (result: SolveResult) => void
  /** Called once per mount with the first outcome: true = clean solve, false = first mistake/hint/reveal. Used for rating. */
  onFirstResult?: (win: boolean) => void
}

/**
 * Interactive board. Remount it (give it a `key`) to load a different puzzle.
 */
export default function ChessBoard({ fen, moves = [], compact = false, showMoves = true, title, prompt, solvedArrows, onSolved, onFirstResult }: Props) {
  const initial = fen || START
  const isPuzzle = moves.length > 1
  // In Lichess puzzles the side to move in the FEN is the opponent, so the
  // player is the other colour and the board is oriented for them.
  const playerColor = isPuzzle ? (new Chess(initial).turn() === 'w' ? 'b' : 'w') : 'w'

  const [played, setPlayed] = useState<Uci[]>([])
  const [selected, setSelected] = useState<Square | null>(null)
  const [flipped, setFlipped] = useState(false)
  const [status, setStatus] = useState('')
  const [hint, setHint] = useState<Square | null>(null)
  const [mistakes, setMistakes] = useState(0)
  const [assisted, setAssisted] = useState(false)
  const [solved, setSolved] = useState(false)
  const reported = useRef(false)
  const report = (win: boolean) => { if (!reported.current) { reported.current = true; onFirstResult?.(win) } }

  const game = useMemo(() => replay(initial, played), [initial, played])
  const step = played.length
  const opponentToMove = isPuzzle && !solved && step < moves.length && step % 2 === 0
  const lastMove = played.length ? played[played.length - 1] : null

  // Play the opponent's moves automatically (the opening move, and each reply).
  useEffect(() => {
    if (!opponentToMove) return
    const t = window.setTimeout(() => setPlayed(p => p.length === step ? [...p, moves[step]] : p), OPPONENT_DELAY)
    return () => window.clearTimeout(t)
  }, [opponentToMove, step, moves])

  useEffect(() => {
    if (isPuzzle && step === 1 && !status) setStatus(prompt ?? `${playerColor === 'w' ? 'White' : 'Black'} to play. Find the best move.`)
  }, [isPuzzle, step, status, playerColor, prompt])

  const finish = (line: Uci[], clean: boolean) => {
    setPlayed(line); setSolved(true); setSelected(null); setHint(null)
    setStatus(clean ? 'Brilliant! Puzzle solved.' : 'Solved. Try it clean next time for full points.')
    if (clean) report(true)
    onSolved?.({ clean })
  }

  const tryMove = (from: Square, to: Square) => {
    const piece = game.get(from)
    // Auto-queen, unless the puzzle line expects an under-promotion here.
    const expected = isPuzzle ? moves[step] : undefined
    const promo = piece?.type === 'p' && (to[1] === '8' || to[1] === '1')
      ? (expected?.startsWith(`${from}${to}`) && expected[4] ? expected[4] : 'q') : undefined
    const next = new Chess(game.fen())
    let move: Move
    try { move = next.move({ from, to, promotion: promo }) } catch {
      setSelected(game.get(to)?.color === game.turn() ? to : null)
      return
    }
    const uci = moveUci(move)
    setSelected(null)

    if (!isPuzzle) {
      setPlayed(p => [...p, uci])
      setStatus(next.isCheckmate() ? 'Checkmate!' : next.isCheck() ? 'Check.' : '')
      return
    }
    // Lichess accepts any move that delivers mate, even if it isn't the stored one.
    if (uci === expected || next.isCheckmate()) {
      const line = [...played, uci]
      setHint(null)
      if (next.isCheckmate() || line.length >= moves.length) finish(line, mistakes === 0 && !assisted)
      else { setPlayed(line); setStatus('Good move. Keep going.') }
    } else {
      setMistakes(m => m + 1)
      report(false)
      setStatus(`${move.san} isn't it. Try again.`)
    }
  }

  const clickSquare = (sq: Square) => {
    if (solved || opponentToMove) return
    if (isPuzzle && game.turn() !== playerColor) return
    if (!selected) { if (game.get(sq)?.color === game.turn()) setSelected(sq); return }
    if (sq === selected) { setSelected(null); return }
    if (game.get(sq)?.color === game.turn()) { setSelected(sq); return }
    tryMove(selected, sq)
  }

  const reset = () => { setPlayed([]); setSelected(null); setHint(null); setSolved(false); setStatus('') }
  const showHint = () => { if (!isPuzzle || solved || opponentToMove) return; setAssisted(true); report(false); setHint(moves[step].slice(0, 2) as Square); setStatus('Hint: move the highlighted piece.') }
  const reveal = () => {
    if (!isPuzzle || solved) return
    setAssisted(true); report(false)
    const line = replay(initial, moves).history()
    finish(moves, false)
    setStatus(`Solution: ${line.slice(1).join(' ')}`)
  }
  const undo = () => { setPlayed(p => p.slice(0, -1)); setSelected(null); setStatus('') }

  const orientBlack = (playerColor === 'b') !== flipped
  const toMoveLabel = solved ? 'Solved' : `${game.turn() === 'w' ? 'White' : 'Black'} to move`
  const history = game.history()

  return <section className={`chess-widget ${compact ? 'compact' : ''} ${solved ? 'is-solved' : ''}`}>
    <div className="board-heading"><div><span className="eyebrow">{isPuzzle ? 'Puzzle' : 'Interactive position'}</span>{title && <strong>{title}</strong>}</div><span className="turn-pill">{toMoveLabel}</span></div>
    <BoardGrid game={game} orientBlack={orientBlack} compact={compact} selected={selected} hint={hint} lastMove={lastMove} arrows={solved ? solvedArrows : undefined} onSquare={clickSquare}/>
    {status && <p className={`board-status ${solved ? 'success' : ''}`}>{status}</p>}
    <div className="board-tools">
      <button onClick={reset}><RotateCcw size={15}/> {isPuzzle ? 'Retry' : 'Reset'}</button>
      {!isPuzzle && <button onClick={undo} disabled={history.length === 0}>Undo</button>}
      <button onClick={() => setFlipped(!flipped)}><FlipHorizontal size={15}/> Flip</button>
      {isPuzzle && !solved && <button className="accent-ghost" onClick={showHint}><Lightbulb size={15}/> Hint</button>}
      {isPuzzle && !solved && <button onClick={reveal}><Eye size={15}/> Show solution</button>}
    </div>
    {!compact && showMoves && <div className="moves"><span>Moves</span><p>{history.length ? history.map((m, i) => <b key={`${m}${i}`}>{i % 2 === 0 ? `${Math.floor(i / 2) + 1}. ` : ''}{m} </b>) : 'The board is ready.'}</p></div>}
  </section>
}
