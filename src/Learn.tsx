import { useMemo, useState } from 'react'
import { ArrowLeft, Check, ChevronRight, TrendingUp, X as XIcon } from 'lucide-react'
import ChessBoard, { type SolveResult } from './ChessBoard'
import { buildTracks, type BuiltTrack, TRACKS } from './curriculum'
import type { AppState, Puzzle } from './types'

type Props = {
  puzzles: Puzzle[]
  state: AppState
  error: string
  recordResult: (p: Puzzle, win: boolean) => void
  solve: (p: Puzzle, r: SolveResult) => void
}

const STAGES = [...new Set(TRACKS.map(t => t.stage))]

export default function Learn({ puzzles, state, error, recordResult, solve }: Props) {
  const tracks = useMemo(() => buildTracks(puzzles), [puzzles])
  const [openId, setOpenId] = useState<string | null>(null)
  const open = tracks.find(t => t.id === openId)
  if (open) return <TrackView track={open} state={state} back={() => setOpenId(null)} recordResult={recordResult} solve={solve}/>

  const done = (t: BuiltTrack) => t.puzzles.filter(p => state.solved.includes(p.id)).length
  const nextOf = (t: BuiltTrack) => t.puzzles.find(p => !state.solved.includes(p.id))
  // Recommended: unfinished tracks whose next puzzle is closest to the user's rating.
  const recommended = tracks
    .filter(t => nextOf(t))
    .sort((a, b) => Math.abs(nextOf(a)!.rating - state.puzzleRating) - Math.abs(nextOf(b)!.rating - state.puzzleRating))
    .slice(0, 3)

  return <div className="page learn-page">
    <header className="page-title"><span className="eyebrow">Learn</span><h1>One idea at a time.</h1><p>Each track teaches one pattern, starting easy and getting harder as you go.</p></header>
    <RatingCard state={state}/>
    {error && <p className="feed-note">Puzzles couldn't load: {error}</p>}
    {recommended.length > 0 && <section><h2>Recommended for your level</h2><div className="track-grid">{recommended.map(t => <TrackCard key={t.id} track={t} done={done(t)} onOpen={() => setOpenId(t.id)} highlight/>)}</div></section>}
    {STAGES.map(stage => {
      const list = tracks.filter(t => t.stage === stage)
      return list.length > 0 && <section key={stage}><h2>{stage}</h2><div className="track-grid">{list.map(t => <TrackCard key={t.id} track={t} done={done(t)} onOpen={() => setOpenId(t.id)}/>)}</div></section>
    })}
  </div>
}

function RatingCard({ state }: { state: AppState }) {
  const h = [...state.ratingHistory.slice(-30)]
  const played = Object.keys(state.attempts).length
  const wins = Object.values(state.attempts).filter(v => v === 'win').length
  const min = Math.min(...h, state.puzzleRating) - 20, max = Math.max(...h, state.puzzleRating) + 20
  const pts = [...h, state.puzzleRating].map((r, i, a) => `${(i / Math.max(1, a.length - 1)) * 100},${40 - ((r - min) / (max - min)) * 40}`).join(' ')
  const delta = h.length ? state.puzzleRating - h[h.length - 1] : 0
  return <div className="rating-card">
    <div><span className="eyebrow">Puzzle rating</span><strong>{state.puzzleRating}{delta !== 0 && <em className={delta > 0 ? 'up' : 'down'}>{delta > 0 ? '+' : ''}{delta}</em>}</strong><small>{played ? `${played} rated puzzles · ${Math.round((wins / played) * 100)}% first-try` : 'Solve puzzles to find your level'}</small></div>
    {h.length > 0 ? <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="spark"><polyline points={pts}/></svg> : <TrendingUp size={34} className="spark-empty"/>}
  </div>
}

function TrackCard({ track, done, onOpen, highlight }: { track: BuiltTrack; done: number; onOpen: () => void; highlight?: boolean }) {
  const total = track.puzzles.length
  const lo = track.puzzles[0].rating, hi = track.puzzles[total - 1].rating
  return <button className={`track-card ${highlight ? 'highlight' : ''} ${done === total ? 'complete' : ''}`} onClick={onOpen}>
    <span className="track-top"><b>{track.title}</b>{done === total ? <Check size={16}/> : <ChevronRight size={16}/>}</span>
    <small>{track.blurb}</small>
    <span className="track-bar"><i style={{ width: `${(done / total) * 100}%` }}/></span>
    <span className="track-meta">{done}/{total} · {lo === hi ? lo : `${lo}–${hi}`}</span>
  </button>
}

function TrackView({ track, state, back, recordResult, solve }: { track: BuiltTrack; state: AppState; back: () => void } & Pick<Props, 'recordResult' | 'solve'>) {
  const firstOpen = track.puzzles.find(p => !state.solved.includes(p.id)) ?? track.puzzles[0]
  const [currentId, setCurrentId] = useState(firstOpen.id)
  const [justSolved, setJustSolved] = useState(false)
  const idx = Math.max(0, track.puzzles.findIndex(p => p.id === currentId))
  const current = track.puzzles[idx]
  const next = track.puzzles.slice(idx + 1).find(p => !state.solved.includes(p.id)) ?? track.puzzles[idx + 1]
  const done = track.puzzles.filter(p => state.solved.includes(p.id)).length
  const go = (id: string) => { setCurrentId(id); setJustSolved(false) }
  return <div className="page track-page">
    <button className="back-link" onClick={back}><ArrowLeft size={16}/> All tracks</button>
    <header className="page-title"><span className="eyebrow">{track.stage}</span><h1>{track.title}</h1><p>{track.blurb}</p></header>
    <div className="track-bar large"><i style={{ width: `${(done / track.puzzles.length) * 100}%` }}/></div>
    <div className="play-layout">
      <div>
        <ChessBoard key={current.id} title={`Step ${idx + 1} of ${track.puzzles.length} · ${current.rating}`} fen={current.fen} moves={current.moves}
          onFirstResult={win => recordResult(current, win)} onSolved={r => { setJustSolved(true); solve(current, r) }}/>
        {justSolved && <p className="puzzle-explanation">{current.explanation}</p>}
        {next ? <button className={justSolved ? 'primary' : 'secondary'} onClick={() => go(next.id)}>Next step <ChevronRight size={15}/></button>
          : done === track.puzzles.length && <p className="puzzle-explanation track-done">Track complete. Nice work.</p>}
      </div>
      <aside className="puzzle-panel">
        <h2>Steps</h2>
        <ol className="step-list">{track.puzzles.map((p, i) => {
          const a = state.attempts[p.id], s = state.solved.includes(p.id)
          return <li key={p.id}><button className={p.id === current.id ? 'active' : ''} onClick={() => go(p.id)}>
            <span className={`step-dot ${s ? (a === 'loss' ? 'meh' : 'ok') : a === 'loss' ? 'bad' : ''}`}>{s ? <Check size={12}/> : a === 'loss' ? <XIcon size={12}/> : i + 1}</span>
            <span>{p.title}<small>{p.rating}</small></span>
          </button></li>
        })}</ol>
      </aside>
    </div>
  </div>
}
