/* A team's colour patch carries the team's whole name, so nobody has to match a colour or
   a code to the legend. The sheet only knows each patch's size in fractions of the plan;
   given the plan's width (on paper, or as drawn on screen) this file turns that into CSS
   pixels and decides, per patch, whether the name fits lying down, standing up, or not at
   all (then the code stays). */

/** CSS pixels in a millimetre (CSS fixes 96 pixels to the inch). */
export const PX_PER_MM = 96 / 25.4

/* The type of a name on the plan; sheet.css (.area__chip--name) uses the same values. */
export const NAME_FONT_PX = 9
export const NAME_LINE_PX = 10
/** More lines than this and a name stops reading as a label. */
export const NAME_MAX_LINES = 3
const NAME_FONT = `600 ${NAME_FONT_PX}px "Barlow Condensed"`

/* Room the name does not get: the area's border (1.5px a side), the chip's padding (2px by
   4px) and its white ring (1.5px), and some slack for type that sets wider than measured. */
const AREA_BORDER_PX = 3
/** The top of an area where its tag hangs in: the cells start below it (sheet.css). */
const TAG_PX = 7
const CELL_GAP_PX = 2
const CHIP_X_PX = 2 * (4 + 1.5)
const CHIP_Y_PX = 2 * (2 + 1.5)
const SLACK = 0.92

export interface Box {
  w: number
  h: number
}

export type NameFit = 'flat' | 'turned' | null

/** The size of each team's cell in an area, in CSS pixels, in the order of
 *  `seats`. The cells split the inside of the area below its tag like the flex row (or
 *  column) in SeatingSheet: by seats, free seats last, 2px between them. */
export function cellBoxes(area: Box, seats: readonly number[], free: number, horizontal: boolean): Box[] {
  const parts = free > 0 ? [...seats, free] : [...seats]
  const total = parts.reduce((sum, n) => sum + n, 0)
  const inner = { w: Math.max(0, area.w - AREA_BORDER_PX), h: Math.max(0, area.h - AREA_BORDER_PX - TAG_PX) }
  const along = Math.max(0, (horizontal ? inner.w : inner.h) - CELL_GAP_PX * (parts.length - 1))
  const across = horizontal ? inner.h : inner.w
  return seats.map((n) => {
    const length = total > 0 ? (along * n) / total : 0
    return horizontal ? { w: length, h: across } : { w: across, h: length }
  })
}

/** The pieces a name may be broken between: after spaces, and after a slash
 *  ("Fire/Varia"), where SeatingSheet puts a <wbr>. */
export function namePieces(name: string): string[] {
  return name
    .trim()
    .split(/\s+/)
    .flatMap((word) => word.split(/(?<=\/)/))
    .filter(Boolean)
}

type Measure = (text: string) => number

/** Whether the name and its seat count, set in lines no wider than `width`, take at most
 *  `lines` lines. Lines fill greedily, as the browser fills them. */
function fitsIn(pieces: readonly string[], width: number, lines: number, measure: Measure): boolean {
  if (lines < 1 || width <= 0) return false
  let used = 1
  let line = ''
  for (const piece of pieces) {
    // A piece that follows a slash joins its line without a space.
    const joined = line === '' ? piece : line.endsWith('/') ? line + piece : `${line} ${piece}`
    if (measure(joined) <= width) {
      line = joined
      continue
    }
    if (measure(piece) > width) return false
    used += 1
    line = piece
    if (used > lines) return false
  }
  return true
}

/** How a team's name goes in a cell of `box` CSS pixels: lying down, turned a quarter
 *  (only in a cell taller than wide), or not at all. */
export function fitName(name: string, seats: number, box: Box, measure: Measure = measureName): NameFit {
  const pieces = [...namePieces(name), String(seats)]
  const tryIn = (w: number, h: number) =>
    fitsIn(pieces, (w - CHIP_X_PX) * SLACK, Math.min(NAME_MAX_LINES, Math.floor((h - CHIP_Y_PX) / NAME_LINE_PX)), measure)
  if (tryIn(box.w, box.h)) return 'flat'
  if (box.h > box.w && tryIn(box.h, box.w)) return 'turned'
  return null
}

/* Widths of Barlow Condensed semibold, in ems, for when the font cannot be measured (tests,
   or a browser without OffscreenCanvas). On the generous side, so an estimate errs towards
   the code. */
function estimate(text: string): number {
  let ems = 0
  for (const ch of text) {
    if (ch === ' ') ems += 0.2
    else if ('iljtf.,:;\'!|/()-'.includes(ch)) ems += 0.28
    else if ('mwMW'.includes(ch)) ems += 0.72
    else if (/[A-Z0-9&]/.test(ch)) ems += 0.52
    else ems += 0.46
  }
  return ems * NAME_FONT_PX
}

let context: OffscreenCanvasRenderingContext2D | null | undefined

/** The width of `text` in the type of a name on the plan, in CSS pixels. */
export function measureName(text: string): number {
  if (context === undefined) {
    context = typeof OffscreenCanvas === 'undefined' ? null : new OffscreenCanvas(1, 1).getContext('2d')
    if (context) context.font = NAME_FONT
  }
  // Until the font has loaded the canvas would measure a fallback face.
  if (!context || (typeof document !== 'undefined' && document.fonts && !document.fonts.check(NAME_FONT))) {
    return estimate(text)
  }
  return context.measureText(text).width
}
