import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Clapperboard, Pause, Play, RotateCcw } from 'lucide-react'
import ChessBoard, { BoardGrid } from './ChessBoard'
import { replay } from './chess-utils'
import type { Clip } from './types'

/** Time each intro move stays on screen. */
const STEP_MS = 1500
const FIRST_MS = 1800

/**
 * Plays a clip spec as an animated board: intro moves with captions and arrows,
 * then pauses on the critical moment and lets the viewer find the move.
 * Autoplays when at least 60% of the card is on screen, like a video feed.
 */
export default function ClipCard({ clip, solved, onSolved }: { clip: Clip; solved: boolean; onSolved: () => void }) {
  const ref = useRef<HTMLElement>(null)
  const [visible, setVisible] = useState(false)
  const [userPaused, setUserPaused] = useState(false)
  const [step, setStep] = useState(0)          // intro moves shown so far
  const [phase, setPhase] = useState<'intro' | 'puzzle' | 'done'>('intro')
  const [run, setRun] = useState(0)            // bumps on replay to remount the puzzle board

  const positions = useMemo(() => clip.intro.map((_, i) => replay(clip.startFen, clip.intro.slice(0, i).map(s => s.move)))
    .concat(replay(clip.startFen, clip.intro.map(s => s.move))), [clip])
  const preFen = positions[positions.length - 1].fen()
  // The side that makes the mistake is to move in preFen; the viewer plays the other side.
  const orientBlack = positions[positions.length - 1].turn() === 'w'
  const playing = visible && !userPaused && phase === 'intro'

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => setVisible(e.intersectionRatio >= 0.6), { threshold: [0, 0.6, 1] })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  useEffect(() => {
    if (!playing) return
    const t = window.setTimeout(() => {
      if (step < clip.intro.length) setStep(step + 1)
      else setPhase('puzzle')
    }, step === 0 ? FIRST_MS : STEP_MS)
    return () => window.clearTimeout(t)
  }, [playing, step, clip.intro.length])

  // Latest caption at or before the current step (captions persist until replaced).
  let caption = clip.hook
  for (let i = 0; i < step; i++) if (clip.intro[i].caption) caption = clip.intro[i].caption!
  const current = clip.intro[step - 1]
  const replayClip = () => { setStep(0); setPhase('intro'); setUserPaused(false); setRun(r => r + 1) }
  const segments = clip.intro.length + 1
  const progress = phase === 'intro' ? step : segments

  return <article ref={ref} className="post-card clip-card">
    <header className="puzzle-card-head">
      <span className="puzzle-badge clip-badge"><Clapperboard size={15}/> {clip.title}</span>
      <span className="puzzle-meta">{clip.white} vs {clip.black} · {clip.year}{solved && <b><Check size={13}/> Found</b>}</span>
    </header>
    <div className="clip-progress" aria-hidden="true">{Array.from({ length: segments }, (_, i) => <i key={i} className={i < progress ? 'on' : ''}/>)}</div>

    {phase === 'intro'
      ? <div className="clip-stage" onClick={() => setUserPaused(p => !p)}>
          <BoardGrid game={positions[step]} orientBlack={orientBlack} lastMove={current?.move ?? null} arrows={current?.arrows}/>
          {!playing && <span className="clip-play"><Play size={30} fill="currentColor"/></span>}
        </div>
      : <ChessBoard key={run} fen={preFen} moves={clip.puzzle.moves} prompt={clip.puzzle.prompt} showMoves={false}
          solvedArrows={clip.solvedArrows} onSolved={() => { setPhase('done'); onSolved() }}/>}

    <p className={`clip-caption ${phase === 'done' ? 'outro' : ''}`}>{phase === 'intro' ? caption : phase === 'puzzle' ? clip.puzzle.caption : clip.outro}</p>
    <footer className="clip-controls">
      {phase === 'intro' && <button onClick={() => setUserPaused(p => !p)}>{playing ? <><Pause size={15}/> Pause</> : <><Play size={15}/> Play</>}</button>}
      {phase === 'intro' && step < clip.intro.length && <button onClick={() => setPhase('puzzle')}>Skip to the puzzle</button>}
      {phase !== 'intro' && <button onClick={replayClip}><RotateCcw size={15}/> Replay clip</button>}
      <small>{clip.event}</small>
    </footer>
  </article>
}
