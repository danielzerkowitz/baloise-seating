import { describe, expect, it } from 'vitest'
import type { Project } from '../domain/types'
import {
  createPlanLibrary,
  newPlanId,
  pickPlan,
  planIdFromUrl,
  urlForPlan,
  VersionRefused,
  VersionsNotSetUp,
  type PlanIndexRows,
  type PlanSummary,
} from './plans'
import { startingProject } from './seed'

function plan(id: string, over: Partial<PlanSummary> = {}): PlanSummary {
  return { id, name: id, updatedAt: '2026-11-01T10:00:00Z', current: false, deleted: false, ...over }
}

/** The plans table, in memory. */
function memoryIndex(start: PlanSummary[] = []) {
  const rows = {
    plans: start.map((p) => ({ ...p })),
    data: new Map<string, Project>(),
    fail: null as Error | null,
    lists: 0,
    async list() {
      rows.lists += 1
      if (rows.fail) throw rows.fail
      return rows.plans.map((p) => ({ ...p }))
    },
    async insert(id: string, data: Project) {
      if (rows.plans.some((p) => p.id === id)) return false
      rows.plans.push(plan(id, { name: data.name, updatedAt: '2026-12-02T09:00:00Z' }))
      rows.data.set(id, data)
      return true
    },
    async setDeleted(id: string, deleted: boolean) {
      for (const p of rows.plans) if (p.id === id) p.deleted = deleted
    },
    async setCurrent(id: string) {
      for (const p of rows.plans) p.current = p.id === id
    },
  }
  return rows satisfies PlanIndexRows
}

describe('pickPlan', () => {
  it('opens the fallback plan when nothing is stored', () => {
    expect(pickPlan([], null, 'main')).toEqual({ id: 'main', current: true, askedMissing: false })
  })

  it('opens the fallback plan when no version is marked as current', () => {
    expect(pickPlan([plan('q1'), plan('main')], null, 'main')).toEqual({ id: 'main', current: true, askedMissing: false })
  })

  it('opens the current version when the link names none', () => {
    const plans = [plan('main'), plan('q1', { current: true })]
    expect(pickPlan(plans, null, 'main')).toEqual({ id: 'q1', current: true, askedMissing: false })
  })

  it('opens the version the link names, and says it is not the current one', () => {
    const plans = [plan('main'), plan('q1', { current: true })]
    expect(pickPlan(plans, 'main', 'main')).toEqual({ id: 'main', current: false, askedMissing: false })
  })

  it('opens the current version when the one in the link is unknown or deleted', () => {
    const plans = [plan('main', { current: true }), plan('old', { deleted: true })]
    expect(pickPlan(plans, 'old', 'main')).toEqual({ id: 'main', current: true, askedMissing: true })
    expect(pickPlan(plans, 'typo', 'main')).toEqual({ id: 'main', current: true, askedMissing: true })
  })

  it('never opens a deleted version, even one still marked as current', () => {
    const plans = [plan('main', { current: true, deleted: true }), plan('q1'), plan('q2', { updatedAt: '2026-12-01T10:00:00Z' })]
    expect(pickPlan(plans, null, 'main').id).toBe('q2')
  })

  it('takes the one marked last when two are marked as current', () => {
    const plans = [plan('q1', { current: true }), plan('q2', { current: true, updatedAt: '2026-12-01T10:00:00Z' })]
    expect(pickPlan(plans, null, 'main').id).toBe('q2')
  })
})

describe('links', () => {
  it('reads the version from the link', () => {
    expect(planIdFromUrl('?plan=2027-q1')).toBe('2027-q1')
    expect(planIdFromUrl('')).toBeNull()
    expect(planIdFromUrl('?plan=')).toBeNull()
    expect(planIdFromUrl('?plan=../etc')).toBeNull()
    expect(planIdFromUrl('?plan=Has Spaces')).toBeNull()
  })

  it('writes the version into the link and takes it out again', () => {
    expect(urlForPlan('https://x.test/app/?a=1#top', '2027-q1')).toBe('https://x.test/app/?a=1&plan=2027-q1#top')
    expect(urlForPlan('https://x.test/app/?plan=old', 'new')).toBe('https://x.test/app/?plan=new')
    expect(urlForPlan('https://x.test/app/?plan=old', null)).toBe('https://x.test/app/')
  })

  it('makes a readable id from a name, and a free one', () => {
    expect(newPlanId('2027 Q1', new Set())).toBe('2027-q1')
    expect(newPlanId('Büro Zürich!', new Set())).toBe('buro-zurich')
    expect(newPlanId('  ', new Set())).toBe('plan')
    expect(newPlanId('2027 Q1', new Set(['2027-q1', '2027-q1-2']))).toBe('2027-q1-3')
    expect(planIdFromUrl(`?plan=${newPlanId('x'.repeat(200), new Set())}`)).not.toBeNull()
  })
})

describe('the library', () => {
  it('decides once which version is open', async () => {
    const rows = memoryIndex([plan('main', { current: true }), plan('q1')])
    const library = createPlanLibrary(rows, 'q1', 'main')
    expect(await library.open()).toEqual({ id: 'q1', current: false, askedMissing: false })
    await rows.setDeleted('q1', true)
    expect((await library.open()).id).toBe('q1')
    expect(rows.lists).toBe(1)
  })

  it('asks again after the table could not be read', async () => {
    const rows = memoryIndex([plan('main'), plan('q1', { current: true })])
    const library = createPlanLibrary(rows, null, 'main')
    rows.fail = new Error('offline')
    await expect(library.open()).rejects.toThrow('offline')
    rows.fail = null
    expect((await library.open()).id).toBe('q1')
  })

  it('opens the one plan of a database from before versions', async () => {
    const rows = memoryIndex()
    rows.fail = new VersionsNotSetUp()
    const library = createPlanLibrary(rows, 'q1', 'main')
    expect(await library.open()).toEqual({ id: 'main', current: true, askedMissing: true })
    await expect(library.list()).rejects.toBeInstanceOf(VersionsNotSetUp)
  })

  it('lists the current version first and marks the default one as current', async () => {
    const rows = memoryIndex([plan('q1', { updatedAt: '2026-12-01T10:00:00Z' }), plan('main'), plan('gone', { deleted: true, current: true })])
    const list = await createPlanLibrary(rows, null, 'main').list()
    expect(list.map((p) => [p.id, p.current])).toEqual([
      ['main', true],
      ['q1', false],
      ['gone', false],
    ])
  })

  it('saves a copy under a new name and a free id', async () => {
    const rows = memoryIndex([plan('main', { current: true }), plan('2027-q1', { deleted: true })])
    const library = createPlanLibrary(rows, null, 'main')
    const project = startingProject()
    const id = await library.saveAs(project, '  2027 Q1 ')
    expect(id).toBe('2027-q1-2')
    expect(rows.data.get(id)).toEqual({ ...project, name: '2027 Q1' })
    // The copy does not become the current version by itself.
    expect((await library.list()).find((p) => p.current)?.id).toBe('main')
  })

  it('refuses to delete the current version and the one that is open', async () => {
    const rows = memoryIndex([plan('main', { current: true }), plan('q1'), plan('q2')])
    const library = createPlanLibrary(rows, 'q1', 'main')
    await expect(library.remove('main')).rejects.toBeInstanceOf(VersionRefused)
    await expect(library.remove('q1')).rejects.toBeInstanceOf(VersionRefused)
    await library.remove('q2')
    expect(rows.plans.filter((p) => p.deleted).map((p) => p.id)).toEqual(['q2'])
    await library.restore('q2')
    expect(rows.plans.some((p) => p.deleted)).toBe(false)
  })

  it('refuses to delete the plan that opens by default when none is marked', async () => {
    const rows = memoryIndex([plan('main'), plan('q1')])
    const library = createPlanLibrary(rows, 'q1', 'main')
    await expect(library.remove('main')).rejects.toBeInstanceOf(VersionRefused)
  })

  it('makes a version current, and knows it for the one that is open', async () => {
    const rows = memoryIndex([plan('main', { current: true }), plan('q1'), plan('gone', { deleted: true })])
    const library = createPlanLibrary(rows, 'q1', 'main')
    expect((await library.open()).current).toBe(false)
    await library.makeCurrent('q1')
    expect(rows.plans.filter((p) => p.current).map((p) => p.id)).toEqual(['q1'])
    expect(await library.open()).toEqual({ id: 'q1', current: true, askedMissing: false })
    await library.makeCurrent('main')
    expect((await library.open()).current).toBe(false)
    await expect(library.makeCurrent('gone')).rejects.toBeInstanceOf(VersionRefused)
  })
})
