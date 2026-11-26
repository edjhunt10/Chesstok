/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Bell, Bookmark, Check, ChevronRight, Compass, ExternalLink, GraduationCap, Heart, Home, MessageCircle, MoreHorizontal, Pause, Play as PlayIcon, Plus, Puzzle as PuzzleIcon, Search, Send, Settings, Share2, UserRound, X } from 'lucide-react'
import ChessBoard, { type SolveResult } from './ChessBoard'
import { BOARD_THEMES, BoardThemeContext, PIECE_SETS, boardVars, defaultBoardSettings, pieceUrl, type BoardSettings } from './theme'
import { findUser, me, posts, useClips, usePuzzles, users } from './data'
import type { AppState, Category, Clip, Comment, Post, Puzzle, User } from './types'
import { STARTING_RATING, pickMany, updateRating } from './curriculum'
import Learn from './Learn'
import ClipCard from './ClipCard'

const blank: AppState = { liked: [], saved: [], following: ['maya'], comments: {}, createdPosts: [], onboarded: false, username: 'you', notifications: true, solved: [], score: 0, board: defaultBoardSettings, puzzleRating: 800, attempts: {}, ratingHistory: [], clipsSolved: [] }
const load = (): AppState => { try { const saved = JSON.parse(localStorage.getItem('chess-social-state') || '{}'); return { ...blank, ...saved, board: { ...defaultBoardSettings, ...saved.board } } } catch { return blank } }
const fmt = (n: number) => n > 999 ? `${(n / 1000).toFixed(n > 9999 ? 0 : 1)}k` : `${n}`
const cats: Category[] = ['For You','Following','Trending','Learning','Entertainment','Puzzles']
const PUZZLE_EVERY = 2 // a puzzle or clip card after every N posts in For You
const FEED_START = 6  // puzzles picked when the feed first loads
type FeedItem = { kind: 'post'; post: Post } | { kind: 'puzzle'; puzzle: Puzzle } | { kind: 'clip'; clip: Clip }
type Page = 'home'|'learn'|'explore'|'create'|'play'|'profile'|'notifications'|'settings'

export default function App() {
  const [state, setState] = useState<AppState>(load)
  const [page, setPage] = useState<Page>('home')
  const [category, setCategory] = useState<Category>('For You')
  const [commentsFor, setCommentsFor] = useState<Post | null>(null)
  const [toast, setToast] = useState('')
  const [profileId, setProfileId] = useState('me')
  const { puzzles, error: puzzleError } = usePuzzles()
  const { clips } = useClips()
  // The feed's puzzles are picked near the user's rating. The first batch uses the
  // rating at app start; each finished puzzle appends one more at the NEW rating,
  // so the feed adapts as you scroll without reshuffling what's already there.
  const [start, setStart] = useState(() => ({ rating: state.puzzleRating, seen: [...state.solved, ...Object.keys(state.attempts)] }))
  const baseFeed = useMemo(() => pickMany(puzzles, start.rating, new Set(start.seen), FEED_START), [puzzles, start])
  const [extraFeed, setExtraFeed] = useState<Puzzle[]>([])
  const feedPuzzles = useMemo(() => [...baseFeed, ...extraFeed], [baseFeed, extraFeed])
  const extendFeed = (n: number, rating = state.puzzleRating) => setExtraFeed(x => {
    const current = [...baseFeed, ...x]
    const exclude = new Set([...current.map(p => p.id), ...state.solved, ...Object.keys(state.attempts)])
    return [...x, ...pickMany(puzzles, rating, exclude, n, current[current.length - 1]?.theme)]
  })
  useEffect(() => { localStorage.setItem('chess-social-state', JSON.stringify(state)) }, [state])
  const say = (message: string) => { setToast(message); window.setTimeout(() => setToast(''), 2200) }
  const allPosts = useMemo(() => [...state.createdPosts, ...posts], [state.createdPosts])
  const toggle = (key: 'liked'|'saved', id: string) => { setState(s => ({ ...s, [key]: s[key].includes(id) ? s[key].filter(v => v !== id) : [...s[key], id] })); say(key === 'liked' ? 'Reaction updated' : 'Saved to your collection') }
  const follow = (id: string) => { const active = state.following.includes(id); setState(s => ({ ...s, following: active ? s.following.filter(v => v !== id) : [...s.following, id] })); say(active ? 'Unfollowed creator' : 'Now following') }
  /** First attempt at a puzzle: moves the rating, awards points on a clean win, and tops up the feed. */
  const recordResult = (p: Puzzle, win: boolean) => {
    if (state.attempts[p.id]) return
    const played = Object.keys(state.attempts).length
    const rating = updateRating(state.puzzleRating, p.rating, win, played)
    const delta = rating - state.puzzleRating
    setState(s => s.attempts[p.id] ? s : {
      ...s, puzzleRating: rating, attempts: { ...s.attempts, [p.id]: win ? 'win' : 'loss' },
      ratingHistory: [...s.ratingHistory, s.puzzleRating].slice(-100), score: s.score + (win ? p.points : 0),
    })
    extendFeed(1, rating)
    say(win ? `+${p.points} pts · Rating ${rating} (+${delta})` : `Rating ${rating} (${delta}). Keep going!`)
  }
  const solve = (p: Puzzle, { clean }: SolveResult) => {
    void clean // points/rating are handled by recordResult on the first attempt
    setState(s => s.solved.includes(p.id) ? s : { ...s, solved: [...s.solved, p.id] })
  }
  const solveClip = (c: Clip) => setState(s => s.clipsSolved.includes(c.id) ? s : { ...s, clipsSolved: [...s.clipsSolved, c.id] })
  const goProfile = (id: string) => { setProfileId(id); setPage('profile') }
  const nav = (to: typeof page) => { setPage(to); window.scrollTo({ top: 0, behavior: 'smooth' }) }
  return <BoardThemeContext.Provider value={state.board}><div className="app-shell" style={boardVars(state.board)}>
    <Sidebar page={page} nav={nav} />
    <main className="main">{page === 'home' && <HomePage posts={allPosts} feedPuzzles={feedPuzzles} clips={clips} extendFeed={extendFeed} recordResult={recordResult} solve={solve} solveClip={solveClip} puzzleError={puzzleError} state={state} category={category} setCategory={setCategory} toggle={toggle} follow={follow} goProfile={goProfile} openComments={setCommentsFor} />}
      {page === 'explore' && <Explore posts={allPosts} goProfile={goProfile} setCategory={setCategory} nav={nav} />}
      {page === 'learn' && <Learn puzzles={puzzles} state={state} error={puzzleError} recordResult={recordResult} solve={solve}/>}
      {page === 'play' && <Play puzzles={puzzles} state={state} solve={solve} recordResult={recordResult} say={say} error={puzzleError} />}
      {page === 'create' && <Create setState={setState} nav={nav} say={say} />}
      {page === 'profile' && <Profile user={profileId === 'me' ? me : findUser(profileId)} posts={allPosts} state={state} follow={follow} goProfile={goProfile} />}
      {page === 'notifications' && <Notifications />}
      {page === 'settings' && <SettingsPage state={state} setState={setState} say={say} />}
    </main>
    <MobileNav page={page} nav={nav}/>{toast && <div className="toast">{toast}</div>}
    {commentsFor && <Comments post={commentsFor} state={state} setState={setState} close={() => setCommentsFor(null)} goProfile={goProfile}/>} 
    {!state.onboarded && <Onboarding complete={(username, level) => { const rating = STARTING_RATING[level] ?? 800; setState(s => ({ ...s, username, onboarded: true, puzzleRating: rating })); setStart({ rating, seen: [] }); setExtraFeed([]) }}/>} 
  </div></BoardThemeContext.Provider>
}

function Onboarding({ complete }: { complete: (username: string, level: string) => void }) { const [name, setName] = useState(''); const [level, setLevel] = useState('Curious beginner'); const [interests, setInterests] = useState<string[]>(['Chess tactics']); const options = ['Entertainment','Chess tactics','Openings','Chess puzzles','Professional chess','Learning and improvement','Competitive play']; const toggle = (value: string) => setInterests(v => v.includes(value) ? v.filter(x => x !== value) : [...v, value]); return <div className="onboarding"><section><button className="brand"><span>♞</span> chess<span>social</span></button><span className="eyebrow">Welcome to the community</span><h1>Let’s tune your <em>chess feed.</em></h1><p>Set up a simulated demo account. You can change this anytime.</p><label>Username<input autoFocus value={name} onChange={e => setName(e.target.value.replace(/[^a-z0-9_]/gi, ''))} placeholder="yourhandle"/></label><label>Playing level<select value={level} onChange={e => setLevel(e.target.value)}><option>Curious beginner</option><option>Club player</option><option>Competitive player</option><option>Master level</option></select></label><b className="interest-label">What brings you here?</b><div className="interest-list">{options.map(o => <button type="button" className={interests.includes(o) ? 'chosen' : ''} onClick={() => toggle(o)} key={o}>{o}</button>)}</div><button className="primary start" onClick={() => complete(name || 'you', level)}>Start exploring <ChevronRight size={16}/></button></section></div> }

function Sidebar({ page, nav }: { page: string; nav: (x: any) => void }) { const items = [[Home,'home','Home'],[GraduationCap,'learn','Learn'],[Compass,'explore','Explore'],[Plus,'create','Create'],[PlayIcon,'play','Play'],[UserRound,'profile','Profile']]; return <aside className="sidebar"><button className="brand" onClick={() => nav('home')}><span>♞</span> chess<span>social</span></button><nav>{items.map(([Icon,id,label]: any) => <button className={page === id ? 'active' : ''} onClick={() => nav(id)} key={id}><Icon size={20}/>{label}</button>)}</nav><div className="side-bottom"><button onClick={() => nav('notifications')}><Bell size={20}/>Notifications<i/></button><button onClick={() => nav('settings')}><Settings size={20}/>Settings</button><div className="demo-user"><b>♞</b><span><strong>You</strong><small>@you</small></span><MoreHorizontal size={17}/></div></div></aside> }
function MobileNav({ page, nav }: { page: string; nav: (x: any) => void }) { return <nav className="mobile-nav">{[[Home,'home'],[GraduationCap,'learn'],[Compass,'explore'],[Plus,'create'],[PlayIcon,'play'],[UserRound,'profile']].map(([I,id]: any) => <button key={id} className={page === id ? 'active' : ''} onClick={() => nav(id)} aria-label={id}><I size={21}/></button>)}</nav> }

function HomePage({ posts: postList, feedPuzzles, clips, extendFeed, recordResult, solve, solveClip, puzzleError, state, category, setCategory, toggle, follow, goProfile, openComments }: any) {
  const filtered: Post[] = category === 'Following' ? postList.filter((p: Post) => state.following.includes(p.creatorId)) : category === 'For You' ? postList : postList.filter((p: Post) => p.category === category)
  const items: FeedItem[] = []
  const puzzleItems: FeedItem[] = feedPuzzles.map((puzzle: Puzzle) => ({ kind: 'puzzle', puzzle }))
  const clipItems: FeedItem[] = clips.map((clip: Clip) => ({ kind: 'clip', clip }))
  if (category === 'For You') {
    // Alternate puzzle / clip slots between posts, then keep going once posts run out.
    const extras: FeedItem[] = []
    for (let i = 0; i < Math.max(puzzleItems.length, clipItems.length); i++) {
      if (puzzleItems[i]) extras.push(puzzleItems[i])
      if (clipItems[i]) extras.push(clipItems[i])
    }
    let q = 0
    filtered.forEach((post, i) => { items.push({ kind: 'post', post }); if ((i + 1) % PUZZLE_EVERY === 0 && q < extras.length) items.push(extras[q++]) })
    items.push(...extras.slice(q))
  } else {
    filtered.forEach(post => items.push({ kind: 'post', post }))
    if (category === 'Puzzles') items.push(...puzzleItems)
    if (category === 'Learning') items.push(...clipItems)
  }
  const endless = category === 'For You' || category === 'Puzzles'
  return <div className="feed-page"><header className="feed-header"><div><span className="eyebrow">Good evening, @{state.username} · Puzzle rating {state.puzzleRating}</span><h1>Find your next <em>brilliant</em> move.</h1></div><button className="icon-button"><Search size={20}/></button></header><div className="categories">{cats.map(c => <button onClick={() => setCategory(c)} className={category === c ? 'current' : ''} key={c}>{c}</button>)}</div>
    {puzzleError && (category === 'For You' || category === 'Puzzles') && <p className="feed-note">Puzzles couldn't load: {puzzleError}</p>}
    <div className="feed">{items.map(item => item.kind === 'post'
      ? <PostCard key={item.post.id} post={item.post} state={state} toggle={toggle} follow={follow} goProfile={goProfile} openComments={openComments}/>
      : item.kind === 'clip'
      ? <ClipCard key={`c-${item.clip.id}`} clip={item.clip} solved={state.clipsSolved.includes(item.clip.id)} onSolved={() => solveClip(item.clip)}/>
      : <PuzzleCard key={`z-${item.puzzle.id}`} puzzle={item.puzzle} solved={state.solved.includes(item.puzzle.id)} onFirstResult={(win: boolean) => recordResult(item.puzzle, win)} onSolved={(r: SolveResult) => solve(item.puzzle, r)}/>)}</div>
    {endless && <FeedSentinel onVisible={() => extendFeed(3)} key={feedPuzzles.length}/>}
  </div>
}

/** Infinite scroll: when this comes into view, ask for more puzzles. */
function FeedSentinel({ onVisible }: { onVisible: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const cb = useRef(onVisible)
  useEffect(() => { cb.current = onVisible })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) cb.current() }, { rootMargin: '400px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return <div ref={ref} className="feed-sentinel" aria-hidden="true"/>
}

function PuzzleCard({ puzzle, solved, onSolved, onFirstResult }: { puzzle: Puzzle; solved: boolean; onSolved: (r: SolveResult) => void; onFirstResult: (win: boolean) => void }) {
  const [done, setDone] = useState(false)
  return <article className="post-card puzzle-card">
    <header className="puzzle-card-head">
      <span className="puzzle-badge"><PuzzleIcon size={15}/> {puzzle.title}</span>
      <span className="puzzle-meta">{puzzle.difficulty} · {puzzle.rating}{solved && <b><Check size={13}/> Solved</b>}</span>
    </header>
    <ChessBoard fen={puzzle.fen} moves={puzzle.moves} showMoves={false} onFirstResult={onFirstResult} onSolved={r => { setDone(true); onSolved(r) }}/>
    {done && <footer className="puzzle-card-foot"><p>{puzzle.explanation}</p>{puzzle.gameUrl && <a href={puzzle.gameUrl} target="_blank" rel="noreferrer">See the original game <ExternalLink size={13}/></a>}</footer>}
  </article>
}

function PostCard({ post, state, toggle, follow, goProfile, openComments }: any) { const creator = findUser(post.creatorId); const liked = state.liked.includes(post.id), saved = state.saved.includes(post.id); const [paused, setPaused] = useState(false); return <article className="post-card"><div className="post-media" style={{ background: post.gradient }}><div className="media-grain"/><div className="media-copy"><span className="video-chip">{post.category}</span><strong>{post.caption.split(' ').slice(0, 6).join(' ')}<br/>— in 30 seconds.</strong><small>CHESS SOCIAL • ORIGINAL</small></div><button className="pause-button" onClick={() => setPaused(!paused)} aria-label="Toggle video playback">{paused ? <PlayIcon size={20} fill="currentColor"/> : <Pause size={20} fill="currentColor"/>}</button>{post.board && <div className="embedded-board"><p>{post.board.prompt}</p><ChessBoard compact fen={post.board.fen}/></div>}</div><div className="post-body"><div className="creator-row"><button className="creator" onClick={() => goProfile(creator.id)}><span className="avatar">{creator.avatar}</span><span><strong>{creator.name}</strong><small>@{creator.username} · {post.createdAt}</small></span></button><button className={`follow ${state.following.includes(creator.id) ? 'following' : ''}`} onClick={() => follow(creator.id)}>{state.following.includes(creator.id) ? 'Following' : 'Follow'}</button></div><p className="caption">{post.caption} <span>{post.hashtags.map((h: string) => `#${h}`).join(' ')}</span></p><div className="actions"><button className={liked ? 'pressed' : ''} onClick={() => toggle('liked', post.id)}><Heart size={20} fill={liked ? 'currentColor' : 'none'}/><b>{fmt(post.likes + (liked ? 1 : 0))}</b></button><button onClick={() => openComments(post)}><MessageCircle size={20}/><b>{fmt(post.comments.length + (state.comments[post.id]?.length || 0))}</b></button><button className={saved ? 'pressed' : ''} onClick={() => toggle('saved',post.id)}><Bookmark size={20} fill={saved ? 'currentColor' : 'none'}/></button><button onClick={() => navigator.clipboard?.writeText(location.href)}><Share2 size={20}/></button></div></div></article> }

function Comments({ post, state, setState, close, goProfile }: any) { const [text, setText] = useState(''); const notes = [...post.comments, ...(state.comments[post.id] || [])]; const submit = (e: FormEvent) => { e.preventDefault(); if (!text.trim()) return; const comment: Comment = { id: crypto.randomUUID(), userId: 'me', text: text.trim(), createdAt: 'now' }; setState((s: AppState) => ({ ...s, comments: { ...s.comments, [post.id]: [...(s.comments[post.id] || []), comment] } })); setText('') }; return <div className="modal-backdrop" onMouseDown={close}><section className="comment-sheet" onMouseDown={e => e.stopPropagation()}><header><div><span className="eyebrow">Discussion</span><h2>{fmt(notes.length)} comments</h2></div><button className="icon-button" onClick={close}><X/></button></header><div className="comment-list">{notes.map((c: Comment) => { const u = findUser(c.userId); return <div className="comment" key={c.id}><button className="avatar" onClick={() => goProfile(u.id)}>{u.avatar}</button><p><b>@{u.username}</b> {c.text}<small>{c.createdAt}</small></p></div>})}</div><form onSubmit={submit}><input value={text} onChange={e => setText(e.target.value)} placeholder="Add a thoughtful move…"/><button aria-label="send comment"><Send size={18}/></button></form></section></div> }

function Explore({ posts: postList, goProfile, setCategory, nav }: any) { const [query,setQuery] = useState(''); const q = query.toLowerCase(); const matches = postList.filter((p: Post) => `${p.caption} ${p.hashtags.join(' ')}`.toLowerCase().includes(q)); const people = users.filter(u => `${u.username} ${u.name}`.toLowerCase().includes(q)); return <div className="page"><header className="page-title"><span className="eyebrow">Discover</span><h1>Explore the board.</h1><p>The sharpest clips, creators and patterns from the chess community.</p></header><label className="search-box"><Search size={20}/><input placeholder="Search creators, openings, puzzles…" value={query} onChange={e => setQuery(e.target.value)}/></label><section><h2>Explore categories</h2><div className="explore-cats">{cats.slice(2).map((c,i) => <button key={c} onClick={() => {setCategory(c);nav('home')}} style={{background: ['#234a5b','#65334b','#6b4b21','#304d37'][i]}}>{c}<ChevronRight size={18}/></button>)}</div></section>{people.length > 0 && <section><h2>Creators</h2><div className="creator-grid">{people.map(u => <button className="creator-card" onClick={() => goProfile(u.id)} key={u.id}><span className="large-avatar">{u.avatar}</span><strong>{u.name}</strong><small>@{u.username}</small><b>{fmt(u.followers)} followers</b></button>)}</div></section>}<section><h2>{query ? 'Results' : 'Trending now'}</h2><div className="discover-grid">{matches.slice(0,6).map((p: Post) => <button onClick={() => {setCategory('For You');nav('home')}} className="discover-card" key={p.id} style={{background:p.gradient}}><span>{p.category}</span><strong>{p.caption}</strong></button>)}</div></section></div> }

function Play({ puzzles: all, state, solve, recordResult, say, error }: { puzzles: Puzzle[]; state: AppState; solve: (p: Puzzle, r: SolveResult) => void; recordResult: (p: Puzzle, win: boolean) => void; say: (x: string) => void; error: string }) {
  const [theme, setTheme] = useState('all')
  const [pickedId, setPickedId] = useState<string | null>(null)
  const themes = useMemo(() => [...new Map(all.map(p => [p.theme, p.title])).entries()], [all])
  const list = all.filter(p => theme === 'all' || p.theme === theme).sort((a, b) => a.rating - b.rating)
  const puzzle = all.find(p => p.id === pickedId) ?? list.find(p => !state.solved.includes(p.id)) ?? list[0]
  const nextPuzzle = () => { const n = list.find(p => p.id !== puzzle?.id && !state.solved.includes(p.id)); if (n) setPickedId(n.id); else say('You have solved every puzzle in this theme!') }
  return <div className="page play-page"><header className="page-title"><span className="eyebrow">Play & improve</span><h1>Make every move count.</h1></header>
    <div className="play-layout"><div>{puzzle
      ? <><ChessBoard key={puzzle.id} title={`${puzzle.title} · ${puzzle.rating}`} fen={puzzle.fen} moves={puzzle.moves} onFirstResult={win => recordResult(puzzle, win)} onSolved={r => solve(puzzle, r)}/><p className="puzzle-explanation">{puzzle.explanation}{puzzle.gameUrl && <> <a href={puzzle.gameUrl} target="_blank" rel="noreferrer">Original game</a></>}</p><button className="primary" onClick={nextPuzzle}>Next puzzle <ChevronRight size={15}/></button></>
      : <p className="puzzle-explanation">{error ? `Puzzles couldn't load: ${error}` : 'Loading puzzles…'}</p>}</div>
      <aside className="puzzle-panel"><div className="score"><span>PUZZLE RATING</span><strong>{state.puzzleRating}</strong><small>{state.score} points · {state.solved.length} of {all.length} solved</small></div>
        <h2>Choose a challenge</h2>
        <select className="theme-select" value={theme} onChange={e => { setTheme(e.target.value); setPickedId(null) }}><option value="all">All themes ({all.length})</option>{themes.map(([key, title]) => <option key={key} value={key}>{title} ({all.filter(p => p.theme === key).length})</option>)}</select>
        <div className="puzzle-list">{list.map(p => <button key={p.id} onClick={() => setPickedId(p.id)} className={p.id === puzzle?.id ? 'puzzle-choice active' : 'puzzle-choice'}><span><b>{state.solved.includes(p.id) ? '✓ ' : ''}{p.title}</b><small>{p.difficulty} · {p.rating}</small></span><em>+{p.points}</em></button>)}</div>
      </aside></div>
    <section className="standalone"><div><span className="eyebrow">Free play</span><h2>Try a position of your own</h2><p>Legal moves, checks, captures, castling, en passant and promotion are handled on the board.</p></div><ChessBoard/></section></div>
}

function Create({ setState, nav, say }: any) { const [caption,setCaption]=useState(''); const [tags,setTags]=useState(''); const [category,setCategory]=useState<Category>('For You'); const [attach,setAttach]=useState(false); const [file,setFile]=useState<File | null>(null); const [preview,setPreview]=useState(''); const publish=(e:FormEvent)=>{e.preventDefault(); if(!caption.trim()) return say('Add a caption before publishing'); const newPost:Post={id:crypto.randomUUID(),creatorId:'me',caption:caption.trim(),hashtags:tags.split(/[ ,]+/).filter(Boolean).map(x=>x.replace('#','')),category,likes:0,saves:0,comments:[],createdAt:'now',gradient:'linear-gradient(145deg,#263348,#825250 60%,#171d2a)',board:attach?{fen:'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',prompt:'White to move'}:undefined};setState((s:AppState)=>({...s,createdPosts:[newPost,...s.createdPosts]}));say('Published to your local demo feed');nav('home')}; const selectFile=(f:File|undefined)=>{if(!f)return;if(!f.type.startsWith('video/'))return say('Please choose a video file');if(f.size>80_000_000)return say('For this demo, choose a video under 80 MB');setFile(f);setPreview(URL.createObjectURL(f))};return <div className="page"><header className="page-title"><span className="eyebrow">Creator studio</span><h1>Share your next move.</h1><p>Posts stay in this browser for the demo — no cloud upload is implied.</p></header><form className="create-layout" onSubmit={publish}><section className="create-card"><label className="upload-zone">{preview?<video src={preview} controls/>:<><span className="upload-icon"><Plus/></span><strong>Drop a video here</strong><small>MP4, WebM or MOV · up to 80 MB</small></>}<input type="file" accept="video/*" onChange={e=>selectFile(e.target.files?.[0])}/></label>{file&&<p className="file-name">{file.name} <button type="button" onClick={()=>{setFile(null);setPreview('')}}>Remove</button></p>}<div className="or">or create a board-only post</div><label className="board-attach"><input type="checkbox" checked={attach} onChange={e=>setAttach(e.target.checked)}/> <span><b>Attach an interactive chess position</b><small>Give followers a move to find.</small></span></label></section><section className="create-card fields"><label>Caption<textarea value={caption} onChange={e=>setCaption(e.target.value)} maxLength={220} placeholder="What should the chess world know?"/></label><label>Hashtags<input value={tags} onChange={e=>setTags(e.target.value)} placeholder="#tactics #opening #blitz"/></label><label>Category<select value={category} onChange={e=>setCategory(e.target.value as Category)}>{cats.map(c=><option key={c}>{c}</option>)}</select></label><div className="publish-row"><button type="button" className="secondary" onClick={()=>nav('home')}>Cancel</button><button className="primary">Publish post</button></div></section></form></div> }

function Profile({ user, posts: postList, state, follow, goProfile }: { user:User; posts:Post[]; state:AppState; follow:(id:string)=>void; goProfile:(id:string)=>void }) { const own = user.id === 'me'; const userPosts = postList.filter(p=>p.creatorId===user.id); return <div className="page profile-page"><section className="profile-hero"><span className="profile-avatar">{user.avatar}</span><div><span className="eyebrow">{own ? `${state.puzzleRating} puzzle rating` : `${user.rating} rapid`}</span><h1>{user.name}{!own && <span className="verified">✓</span>}</h1><p>@{user.username}</p><p className="bio">{user.bio}</p><div className="profile-stats"><b>{fmt(user.followers + (!own && state.following.includes(user.id)?1:0))}<small>Followers</small></b><b>{fmt(user.following)}<small>Following</small></b><b>{userPosts.length}<small>Posts</small></b></div></div>{!own&&<button className={`follow large ${state.following.includes(user.id)?'following':''}`} onClick={()=>follow(user.id)}>{state.following.includes(user.id)?'Following':'Follow'}</button>}</section><div className="profile-tabs"><button className="current">Posts</button>{own&&<button>Saved</button>}</div><div className="profile-grid">{(own ? postList.filter(p=>state.saved.includes(p.id) || p.creatorId==='me') : userPosts).map(p=><button key={p.id} style={{background:p.gradient}}><span>{p.category}</span><strong>{p.caption}</strong><small><Heart size={13}/> {fmt(p.likes)}</small></button>)}</div>{!own&&<section className="profile-suggestions"><h2>More to follow</h2>{users.filter(u=>u.id!==user.id).slice(0,3).map(u=><button onClick={()=>goProfile(u.id)} key={u.id}><span className="avatar">{u.avatar}</span>@{u.username}<ChevronRight/></button>)}</section>}</div> }

function Notifications(){return <div className="page"><header className="page-title"><span className="eyebrow">Stay in the loop</span><h1>Notifications</h1></header><div className="notification-list">{['Maya Chen followed you','Your tactic post was liked by @knightshift','Alina replied: “Exactly — control the centre.”','Daily puzzle is ready to solve'].map((n,i)=><article key={n}><span>{i===0?'♟':i===1?'♥':i===2?'✦':'♞'}</span><p>{n}<small>{i+1}h ago</small></p><i/></article>)}</div></div>}
function SettingsPage({state,setState,say}:any){return <div className="page settings-page"><header className="page-title"><span className="eyebrow">Account</span><h1>Settings</h1></header><section><h2>Preferences</h2><label className="setting"><span><b>Push notifications</b><small>Likes, comments and community activity</small></span><input type="checkbox" checked={state.notifications} onChange={e=>setState((s:AppState)=>({...s,notifications:e.target.checked}))}/></label><label className="setting"><span><b>Private profile</b><small>Only approved followers can see your posts</small></span><input type="checkbox"/></label></section><BoardSettingsSection board={state.board} update={(b: Partial<BoardSettings>) => setState((s: AppState) => ({ ...s, board: { ...s.board, ...b } }))}/><section><h2>Demo account</h2><button className="danger" onClick={()=>{localStorage.removeItem('chess-social-state');setState(blank);say('Demo account reset')}}>Reset local demo data</button></section></div>}

const PREVIEW_FEN = 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R w KQkq - 0 5'
function BoardSettingsSection({ board, update }: { board: BoardSettings; update: (b: Partial<BoardSettings>) => void }) {
  return <section className="board-settings"><h2>Board &amp; pieces</h2>
    <div className="board-settings-grid">
      <div className="board-preview"><ChessBoard fen={PREVIEW_FEN} showMoves={false}/></div>
      <div>
        <b className="settings-label">Board</b>
        <div className="swatches">{BOARD_THEMES.map(t => <button key={t.id} className={board.board === t.id ? 'chosen' : ''} onClick={() => update({ board: t.id })} aria-label={`${t.name} board`}><span className="swatch" style={{ background: `conic-gradient(${t.dark} 0 25%, ${t.light} 0 50%, ${t.dark} 0 75%, ${t.light} 0)` }}/>{t.name}</button>)}</div>
        <b className="settings-label">Pieces</b>
        <div className="piece-sets">{PIECE_SETS.map(p => <button key={p.id} className={board.pieces === p.id ? 'chosen' : ''} onClick={() => update({ pieces: p.id })}><span><img src={pieceUrl(p.id, 'w', 'n')} alt=""/><img src={pieceUrl(p.id, 'b', 'q')} alt=""/></span>{p.name}</button>)}</div>
        <label className="setting"><span><b>Coordinates</b><small>Show a–h and 1–8 on the board edges</small></span><input type="checkbox" checked={board.coords} onChange={e => update({ coords: e.target.checked })}/></label>
        <label className="setting"><span><b>Highlight last move</b><small>Tint the squares of the previous move</small></span><input type="checkbox" checked={board.highlights} onChange={e => update({ highlights: e.target.checked })}/></label>
      </div>
    </div>
  </section>
}
