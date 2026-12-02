import { useSyncExternalStore } from 'react'
import type { Floor, Id, Project, Weekday } from '../domain/types'

/* What the planner is looking at: view, day, floor, selection. Not part of the project and
   not undoable. Any component may read it with `useUi()` and change it with `setUi()`. */

/** `teams` is the "Teams and days" matrix. */
export type View = 'plan' | 'teams' | 'floors'

export interface Spotlight {
  areaId: Id | null
  teamId: Id | null
  /** Changes on every request, so the same target can be spotlighted twice in a row. */
  token: number
}

export interface UiState {
  view: View
  /** The weekday shown in the Plan view. */
  day: Weekday
  /** The floor shown in the Plan and Floors views. Null means "the top floor"; use
   *  `currentFloor()` to resolve it. */
  floorId: Id | null
  /** Plan view: the team being seated, if any. */
  activeTeamId: Id | null
  /** The selected area: inspected in the Plan view, edited in the Floors view. */
  selectedAreaId: Id | null
  /** Plan view: which list the side panel shows. */
  sideTab: 'teams' | 'conflicts'
  /** Something to draw the eye to on the plan (after "Show on plan"). */
  spotlight: Spotlight | null
  /** Teams view: the team whose name field should take focus (just added). */
  focusTeamId: Id | null
  /** Teams view: the table under headings for domains and ARTs, or as one flat list. */
  teamsGrouping: 'org' | 'none'
  /** Teams view: the headings of the grouped table that are closed (see orgGroups.ts). */
  collapsedGroups: readonly string[]
}

const INITIAL: UiState = {
  view: 'plan',
  day: 'mon',
  floorId: null,
  activeTeamId: null,
  selectedAreaId: null,
  sideTab: 'teams',
  spotlight: null,
  focusTeamId: null,
  teamsGrouping: 'org',
  collapsedGroups: [],
}

let state: UiState = INITIAL

const listeners = new Set<() => void>()
let spotlightToken = 0

export function getUi(): UiState {
  return state
}

export function setUi(change: Partial<UiState>): void {
  let changed = false
  for (const key of Object.keys(change) as (keyof UiState)[]) {
    if (change[key] !== state[key]) changed = true
  }
  if (!changed) return
  state = { ...state, ...change }
  for (const listener of [...listeners]) listener()
}

/** Back to the starting view state (for tests). */
export function resetUi(): void {
  state = INITIAL
  for (const listener of [...listeners]) listener()
}

export function useUi(): UiState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    getUi,
    getUi,
  )
}

/** The floor to show: the chosen one, or the top floor when nothing (valid) is chosen. */
export function currentFloor(project: Project, ui: Pick<UiState, 'floorId'>): Floor | undefined {
  return project.floors.find((f) => f.id === ui.floorId) ?? project.floors[project.floors.length - 1]
}

/** Go to the Plan view at a day and floor and draw attention to an area and/or a team. */
export function showOnPlan(target: { day?: Weekday | null; floorId?: Id | null; areaId?: Id | null; teamId?: Id | null }): void {
  spotlightToken += 1
  setUi({
    view: 'plan',
    ...(target.day ? { day: target.day } : {}),
    ...(target.floorId ? { floorId: target.floorId } : {}),
    selectedAreaId: target.areaId ?? null,
    spotlight:
      target.areaId || target.teamId
        ? { areaId: target.areaId ?? null, teamId: target.teamId ?? null, token: spotlightToken }
        : null,
  })
}
