import { createContext, useContext, type CSSProperties } from 'react'

/** Board colour presets. `last` is the move highlight tint. */
export const BOARD_THEMES = [
  { id: 'green',  name: 'Green',  light: '#ebecd0', dark: '#739552', last: '#f5f68280' },
  { id: 'brown',  name: 'Brown',  light: '#f0d9b5', dark: '#b58863', last: '#cdd26a99' },
  { id: 'blue',   name: 'Blue',   light: '#dee3e6', dark: '#8ca2ad', last: '#c3d88799' },
  { id: 'sage',   name: 'Sage',   light: '#e9e2d1', dark: '#7a977c', last: '#d9f36d80' },
  { id: 'slate',  name: 'Slate',  light: '#d9d9d9', dark: '#7d8796', last: '#f6eb7280' },
  { id: 'purple', name: 'Purple', light: '#ece4f4', dark: '#8f76b5', last: '#f2d77a99' },
  { id: 'coral',  name: 'Coral',  light: '#f3e2d6', dark: '#d07a68', last: '#f9e07a99' },
  { id: 'night',  name: 'Night',  light: '#8f9aa6', dark: '#3f4a57', last: '#d9f36d66' },
] as const

/**
 * Piece sets in public/pieces/<id>/ (wK.svg, bQ.svg, ...). All are from the
 * Lichess repository and licensed for commercial use. See public/pieces/CREDITS.md.
 */
export const PIECE_SETS = [
  { id: 'cburnett', name: 'Classic' },
  { id: 'merida',   name: 'Merida' },
  { id: 'chessnut', name: 'Chessnut' },
  { id: 'fantasy',  name: 'Fantasy' },
  { id: 'celtic',   name: 'Celtic' },
  { id: 'spatial',  name: 'Spatial' },
] as const

export type BoardSettings = {
  board: string
  pieces: string
  coords: boolean
  highlights: boolean
}

export const defaultBoardSettings: BoardSettings = { board: 'green', pieces: 'cburnett', coords: true, highlights: true }

export const BoardThemeContext = createContext<BoardSettings>(defaultBoardSettings)
export const useBoardTheme = () => useContext(BoardThemeContext)

export const pieceUrl = (set: string, color: 'w' | 'b', type: string) =>
  `${import.meta.env.BASE_URL}pieces/${set}/${color}${type.toUpperCase()}.svg`

/** CSS variables for the chosen board colours; put on a wrapping element. */
export function boardVars(settings: BoardSettings): CSSProperties {
  const t = BOARD_THEMES.find(b => b.id === settings.board) ?? BOARD_THEMES[0]
  return { '--sq-light': t.light, '--sq-dark': t.dark, '--sq-last': t.last } as CSSProperties
}
