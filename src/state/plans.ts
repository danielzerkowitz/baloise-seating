import type { SupabaseClient } from '@supabase/supabase-js'
import { LIMITS, boundedText } from '../domain/limits'
import type { Project } from '../domain/types'

/* The versions of the plan. In the database every row of the `plans` table is one version:
   a whole plan of its own (floors, teams, seating), with the plan's name as its name. One of
   them is the current version, the one that opens for everyone who uses the link without
   naming a version; `?plan=<id>` in the link opens another.

   "Version" here is what the planner calls it. It is not the `version` number of a row,
   which counts saves (see storage.ts).

   A deleted version is only marked as deleted and can be brought back: there is no sign-in,
   so the app may never really delete a plan. */

export interface PlanSummary {
  id: string
  name: string
  /** When it was last saved, as an ISO date. */
  updatedAt: string
  /** The version that opens when the link names none. */
  current: boolean
  deleted: boolean
}

/** The plans table, as the versions need it. */
export interface PlanIndexRows {
  /** Every row, deleted ones included, without the plans themselves (they hold images).
   *  Throws `VersionsNotSetUp` when the table has no columns for versions yet. */
  list(): Promise<PlanSummary[]>
  /** Adds the row; false when a row with this id is already there. */
  insert(id: string, data: Project): Promise<boolean>
  setDeleted(id: string, deleted: boolean): Promise<void>
  /** Makes this row the current one and no other. */
  setCurrent(id: string): Promise<void>
}

/** The database was not updated for versions yet (the plan_versions migration). */
export class VersionsNotSetUp extends Error {
  constructor() {
    super('The database has no versions yet.')
    this.name = 'VersionsNotSetUp'
  }
}

/** What the planner asked for cannot be done; the message says why, in their words. */
export class VersionRefused extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'VersionRefused'
  }
}

export interface OpenPlan {
  id: string
  /** Whether it is the current version. */
  current: boolean
  /** The link named a version that is not there (any more): this one was opened instead. */
  askedMissing: boolean
}

export interface PlanLibrary {
  /** Which version this window works on. Decided once, from the link and the table. */
  open(): Promise<OpenPlan>
  /** All versions, deleted ones included, the current one first, then newest first. */
  list(): Promise<PlanSummary[]>
  /** Stores a copy of the project as a new version under this name; returns its id. */
  saveAs(project: Project, name: string): Promise<string>
  /** Marks a version as deleted. Refused for the current version and the one open here. */
  remove(id: string): Promise<void>
  restore(id: string): Promise<void>
  makeCurrent(id: string): Promise<void>
}

// ---------------------------------------------------------------------------
// Which version to open
// ---------------------------------------------------------------------------

const newestFirst = (a: PlanSummary, b: PlanSummary) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0)

/** The version to open: the one asked for when it is there, else the current one, else the
 *  plan with the fallback id, else the newest. With nothing stored it is the fallback id,
 *  which the app then starts. */
export function pickPlan(plans: readonly PlanSummary[], asked: string | null, fallback: string): OpenPlan {
  const live = plans.filter((plan) => !plan.deleted)
  const found = asked === null ? undefined : live.find((plan) => plan.id === asked)
  const askedMissing = asked !== null && !found
  // Without a marked version, the one that opens by default is in effect the current one.
  const byDefault =
    live.filter((plan) => plan.current).sort(newestFirst)[0] ??
    live.find((plan) => plan.id === fallback) ??
    [...live].sort(newestFirst)[0]
  if (!byDefault) return { id: fallback, current: true, askedMissing }
  const picked = found ?? byDefault
  return { id: picked.id, current: picked.id === byDefault.id, askedMissing }
}

/** How ids of plans look: lower case letters, digits and dashes. */
const PLAN_ID = /^[a-z0-9][a-z0-9-]{0,63}$/

/** The version a link asks for (`?plan=2027-q1`), or null when it names none. */
export function planIdFromUrl(search: string): string | null {
  const asked = new URLSearchParams(search).get('plan')
  return asked !== null && PLAN_ID.test(asked) ? asked : null
}

/** The link to a version; with null, the link that names none (the current version). */
export function urlForPlan(href: string, id: string | null): string {
  const url = new URL(href)
  if (id === null) url.searchParams.delete('plan')
  else url.searchParams.set('plan', id)
  return url.toString()
}

/** An id for a new version, readable in a link: "2027 Q1" becomes "2027-q1", and
 *  "2027-q1-2" when that is taken. */
export function newPlanId(name: string, taken: ReadonlySet<string>): string {
  const slug =
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48)
      .replace(/-+$/, '') || 'plan'
  if (!taken.has(slug)) return slug
  for (let n = 2; ; n += 1) {
    const id = `${slug}-${n}`
    if (!taken.has(id)) return id
  }
}

// ---------------------------------------------------------------------------
// The library
// ---------------------------------------------------------------------------

/** The versions in `rows`. `asked` is the version the link names, `fallback` the plan that
 *  opens when no version is marked as current. */
export function createPlanLibrary(rows: PlanIndexRows, asked: string | null, fallback: string): PlanLibrary {
  let opened: Promise<OpenPlan> | null = null

  async function decide(): Promise<OpenPlan> {
    try {
      return pickPlan(await rows.list(), asked, fallback)
    } catch (error) {
      // A database from before versions: there is the one plan, as there always was.
      if (error instanceof VersionsNotSetUp) return { id: fallback, current: true, askedMissing: asked !== null }
      throw error
    }
  }

  function open(): Promise<OpenPlan> {
    // Decided once, so the window never moves to another version on its own. A failure is
    // not kept: the next call asks again.
    opened ??= decide().catch((error: unknown) => {
      opened = null
      throw error
    })
    return opened
  }

  async function list(): Promise<PlanSummary[]> {
    const plans = await rows.list()
    const live = plans.filter((plan) => !plan.deleted)
    const currentId = live.length > 0 ? pickPlan(plans, null, fallback).id : null
    return plans
      .map((plan) => ({ ...plan, current: !plan.deleted && plan.id === currentId }))
      .sort((a, b) => Number(b.current) - Number(a.current) || newestFirst(a, b))
  }

  return {
    open,
    list,

    async saveAs(project, name) {
      const copy: Project = { ...project, name: boundedText(name.trim(), LIMITS.name) }
      const taken = new Set((await rows.list()).map((plan) => plan.id))
      // Someone else may take the id in between: then try the next one.
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const id = newPlanId(copy.name, taken)
        if (await rows.insert(id, copy)) return id
        taken.add(id)
      }
      throw new Error('Could not find a free id for the new version.')
    },

    async remove(id) {
      const plans = await list()
      const plan = plans.find((p) => p.id === id)
      if (!plan || plan.deleted) return
      if (plan.current) throw new VersionRefused('The current version cannot be deleted. Make another version current first.')
      if (id === (await open()).id) throw new VersionRefused('The version you have open cannot be deleted. Open another one first.')
      await rows.setDeleted(id, true)
    },

    restore: (id) => rows.setDeleted(id, false),

    async makeCurrent(id) {
      const plan = (await rows.list()).find((p) => p.id === id)
      if (!plan || plan.deleted) throw new VersionRefused('This version is not there any more.')
      await rows.setCurrent(id)
      // What this window has open did not change, but whether it is the current one did.
      if (opened) {
        const was = await opened
        opened = Promise.resolve({ ...was, current: was.id === id })
      }
    },
  }
}

// ---------------------------------------------------------------------------
// Supabase
// ---------------------------------------------------------------------------

const TABLE = 'plans'
/** Postgres: a row with this key is already there. */
const UNIQUE_VIOLATION = '23505'
/** Postgres and PostgREST: the column does not exist. */
const NO_SUCH_COLUMN = new Set(['42703', 'PGRST204'])

interface IndexRow {
  id: string
  name: string | null
  updated_at: string
  is_current: boolean
  deleted_at: string | null
}

/** The plans table in Supabase. */
export function supabasePlanIndex(client: SupabaseClient): PlanIndexRows {
  return {
    async list() {
      const { data, error } = await client.from(TABLE).select('id, name:data->>name, updated_at, is_current, deleted_at')
      if (error) throw NO_SUCH_COLUMN.has(error.code) ? new VersionsNotSetUp() : error
      return ((data ?? []) as unknown as IndexRow[]).map((row) => ({
        id: row.id,
        name: row.name ?? '',
        updatedAt: row.updated_at,
        current: row.is_current,
        deleted: row.deleted_at !== null,
      }))
    },

    async insert(id, data) {
      const { error } = await client.from(TABLE).insert({ id, data, version: 1 })
      if (error?.code === UNIQUE_VIOLATION) return false
      if (error) throw error
      return true
    },

    async setDeleted(id, deleted) {
      const { error } = await client
        .from(TABLE)
        .update({ deleted_at: deleted ? new Date().toISOString() : null })
        .eq('id', id)
      if (error) throw NO_SUCH_COLUMN.has(error.code) ? new VersionsNotSetUp() : error
    },

    async setCurrent(id) {
      // The new one first: should the second step fail there are two for a moment, never
      // none, and the one marked last is the one that counts.
      const marked = await client.from(TABLE).update({ is_current: true }).eq('id', id).select('id')
      if (marked.error) throw NO_SUCH_COLUMN.has(marked.error.code) ? new VersionsNotSetUp() : marked.error
      if ((marked.data ?? []).length === 0) throw new VersionRefused('This version is not there any more.')
      const { error } = await client.from(TABLE).update({ is_current: false }).neq('id', id).eq('is_current', true)
      if (error) throw error
    },
  }
}
