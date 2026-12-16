import { describe, expect, it } from 'vitest'
import { PX_PER_MM, cellBoxes, fitName, namePieces } from './nameFit'

const mm = (w: number, h: number) => ({ w: w * PX_PER_MM, h: h * PX_PER_MM })
// Every character 4px wide: easy to count.
const mono = (text: string) => text.length * 4

describe('cellBoxes', () => {
  it('splits an area by seats along its length, free seats last', () => {
    const [a, b] = cellBoxes({ w: 103, h: 50 }, [4, 2], 2, true)
    // 100 by 40 inside the border and below the tag, 2 gaps of 2px between three cells.
    expect(a).toEqual({ w: 48, h: 40 })
    expect(b).toEqual({ w: 24, h: 40 })
  })

  it('stacks the cells of an area taller than wide', () => {
    expect(cellBoxes({ w: 43, h: 110 }, [4], 0, false)).toEqual([{ w: 40, h: 100 }])
  })
})

describe('namePieces', () => {
  it('breaks after spaces and slashes', () => {
    expect(namePieces('Fire/Varia Policy Design')).toEqual(['Fire/', 'Varia', 'Policy', 'Design'])
    expect(namePieces('  Content M&I ')).toEqual(['Content', 'M&I'])
  })
})

describe('fitName', () => {
  it('lays a name down where it fits on up to three lines', () => {
    // 100px wide leaves 81px of line: "Claims Design 14" (16 characters, 64px) on one.
    expect(fitName('Claims Design', 14, { w: 100, h: 20 }, mono)).toBe('flat')
    // 60px wide leaves 44px: "Fire/Varia" (40px), "Policy" (24px), "Design 4" (32px).
    expect(fitName('Fire/Varia Policy Design', 4, { w: 60, h: 40 }, mono)).toBe('flat')
  })

  it('turns a name in a tall, narrow cell', () => {
    expect(fitName('Claims Design', 14, { w: 20, h: 100 }, mono)).toBe('turned')
  })

  it('leaves the code where the name does not fit either way', () => {
    // Four lines would be needed.
    expect(fitName('Fire/Varia Policy Design', 4, { w: 45, h: 45 }, mono)).toBeNull()
    // A word wider than the cell.
    expect(fitName('Mainframe', 8, { w: 30, h: 30 }, mono)).toBeNull()
  })

  it('finds room for most names in a four-desk block on paper', () => {
    // A 4-desk block of floor 14.3 prints about 16 by 25 mm; the estimate is used here.
    for (const name of ['Fire/Varia Policy Design', 'Mobility Policy Design', 'Program Support/DXC', 'Mainframe']) {
      expect(fitName(name, 4, mm(16, 25))).toBe('flat')
    }
    // Half of it, for each of two teams.
    expect(fitName('Claims Design', 2, mm(16, 12))).toBe('flat')
    // A third of a 2-desk block is too small.
    expect(fitName('Claims Design', 1, mm(5, 13))).toBeNull()
  })
})
