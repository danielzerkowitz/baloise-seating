import { useSyncExternalStore } from 'react'
import { findIssues, type Issue } from '../domain/conflicts'
import { reduce, type Action } from '../domain/reducer'
import type { Project } from '../domain/types'
import { createHistoryStore, type DispatchOptions } from './createHistoryStore'
import { loadSavedProjectIfReadable, setAsideSavedProject } from './persist'
import { createSaver, type SaveStatus } from './saving'
import { startingProject } from './seed'
import { letIn, session } from './session'
import { urlForPlan, type OpenPlan, type PlanLibrary, type PlanSummary } from './plans'
import { planLibrary, planStorage } from './storage'
import { toast } from '../ui/primitives'

/* The one project the app works on, with undo and redo, saved as you go: to the
   shared database when Supabase is set up, otherwise to this browser.

   Components read with the hooks (`useProject`, `useIssues`, ...) and change things with
   `dispatch(action)`. Nothing else may touch the project. */

export const projectStore = createHistoryStore<Project, Action>(reduce, startingProject())

/** Apply a change. Pass `{ coalesce: 'some-key' }` for edits that arrive in a burst (typing,
 *  dragging) so they undo as one step. */
export function dispatch(action: Action, options?: DispatchOptions): void {
  if (refusedAsViewOnly()) return
  projectStore.dispatch(action, options)
}

export function undo(): void {
  if (canEdit()) projectStore.undo()
}

export function redo(): void {
  if (canEdit()) projectStore.redo()
}

// ---------------------------------------------------------------------------
// Who may change the plan
// ---------------------------------------------------------------------------

/** Whether whoever is at work may change the plan. With the shared database that is for
 *  editors and the administrator (the database refuses anyone else); in the browser the
 *  plan is one's own. */
export function canEdit(): boolean {
  return session ? session.canEdit() : true
}

const never = () => () => undefined

export function useCanEdit(): boolean {
  return useSyncExternalStore(session?.subscribe ?? never, canEdit, canEdit)
}

export const VIEW_ONLY_HELP =
  'You can look at this plan, not change it. Ask the administrator of the planner to make you an editor.'

let saidViewOnlyAt = 0

/** True when the plan may not be changed here; says so, but not on every key pressed. */
function refusedAsViewOnly(): boolean {
  if (canEdit()) return false
  const now = Date.now()
  if (now - saidViewOnlyAt > 5000) {
    saidViewOnlyAt = now
    toast(VIEW_ONLY_HELP)
  }
  return true
}

/** The "Undo" for a toast that reports the edit just made: `toast('Removed Floor 4',
 *  undoAction())`. It takes back exactly that edit. Once the plan has changed again it is no
 *  longer valid, so a later click can never undo something else. */
export function undoAction(): { label: string; run: () => void; stillValid: () => boolean } {
  const edited = projectStore.getState()
  const stillValid = () => projectStore.getState() === edited
  return {
    label: 'Undo',
    run: () => {
      if (stillValid()) projectStore.undo()
    },
    stillValid,
  }
}

/** The current project, outside React (event handlers, action creators). */
export function getProject(): Project {
  return projectStore.getState()
}

export function useProject(): Project {
  return useSyncExternalStore(projectStore.subscribe, projectStore.getState, projectStore.getState)
}

export function useHistory(): { canUndo: boolean; canRedo: boolean } {
  return useSyncExternalStore(projectStore.subscribe, projectStore.getSnapshot, projectStore.getSnapshot)
}

const issueCache = new WeakMap<Project, Issue[]>()

/** All issues of a project; computed once per project snapshot. */
export function issuesOf(project: Project): Issue[] {
  let issues = issueCache.get(project)
  if (!issues) {
    issues = findIssues(project)
    issueCache.set(project, issues)
  }
  return issues
}

export function useIssues(): Issue[] {
  return issuesOf(useProject())
}

// ---------------------------------------------------------------------------
// Saving
// ---------------------------------------------------------------------------

export type { SaveStatus } from './saving'

const saver = createSaver(projectStore, {
  storage: planStorage,
  starting: startingProject,
  readOnly: () => !canEdit(),
  // Never blocks opening the shared plan: a leftover that cannot be read is left alone.
  leftInBrowser: loadSavedProjectIfReadable,
})

/** Where the plan is kept: the shared database, or only this browser. */
export const savedIn: 'database' | 'browser' = planStorage.where

export function useSaveStatus(): SaveStatus {
  return useSyncExternalStore(saver.subscribe, saver.getStatus, saver.getStatus)
}

/** After a conflict: take the plan someone else saved, dropping the edits made here. */
export const loadLatestPlan = (): Promise<void> => saver.loadLatest()
/** After a conflict: save this plan over the one someone else saved. */
export const keepMyPlan = (): Promise<void> => saver.keepMine()

/** Browser only, when the plan stored there cannot be read: keeps that plan aside in the
 *  browser and starts a new one. */
export async function startNewPlanInBrowser(): Promise<void> {
  await setAsideSavedProject()
  await startPersistence()
}

// ---------------------------------------------------------------------------
// Versions
// ---------------------------------------------------------------------------

export type { PlanSummary } from './plans'
export { VersionRefused, VersionsNotSetUp } from './plans'

/** The versions of the plan, as the views use them. */
export interface Versions {
  /** Which version this window has open. */
  opened(): Promise<OpenPlan>
  list(): Promise<PlanSummary[]>
  /** Opens another version in this window; null opens the current one. Saves first. */
  openVersion(id: string | null): Promise<void>
  /** Saves a copy of the plan on screen under a new name and opens it. */
  saveAs(name: string): Promise<void>
  remove(id: string): Promise<void>
  restore(id: string): Promise<void>
  makeCurrent(id: string): Promise<void>
}

/** The plan on screen has changes that could not be saved, so it cannot be left. */
export class UnsavedChanges extends Error {
  constructor() {
    super('The latest changes could not be saved.')
    this.name = 'UnsavedChanges'
  }
}

/** Every version is a page of its own: opening one loads the app again on its link. That
 *  keeps one window on one version, with its own saving and its own undo. */
async function leaveFor(id: string | null): Promise<void> {
  await saver.flush()
  if (saver.hasUnsaved()) throw new UnsavedChanges()
  window.location.assign(urlForPlan(window.location.href, id))
}

/** The versions of the plan; null when the plan is kept in this browser only. */
export const versions: Versions | null = planLibrary && versionsOf(planLibrary)

function versionsOf(library: PlanLibrary): Versions {
  return {
    opened: library.open,
    list: library.list,
    openVersion: leaveFor,
    async saveAs(name) {
      // The version on screen keeps everything up to here; the copy starts from it.
      await saver.flush()
      if (saver.hasUnsaved()) throw new UnsavedChanges()
      await leaveFor(await library.saveAs(getProject(), name))
    },
    remove: library.remove,
    restore: library.restore,
    makeCurrent: library.makeCurrent,
  }
}

/** The link named a version that is not there: say so, and stop the link from naming it. */
async function sayWhenAnotherVersionOpened(): Promise<void> {
  if (!planLibrary || typeof window === 'undefined') return
  try {
    if (!(await planLibrary.open()).askedMissing) return
  } catch {
    return
  }
  window.history.replaceState(null, '', urlForPlan(window.location.href, null))
  toast('The version in the link is not there any more. This is the current version.')
}

/** Opens the app: the plan at once in the browser; with the shared database once someone
 *  who was let in is signed in. Signed out again, or blocked, the page starts over without the plan. */
export function startApp(): void {
  if (!session) {
    void startPersistence()
    return
  }
  const auth = session
  let opened = false
  auth.subscribe(() => {
    const state = auth.getState()
    const welcome = state.status === 'signedIn' && letIn(state.account)
    if (welcome && !opened) {
      opened = true
      void startPersistence()
    } else if (opened && !welcome && state.status !== 'loading') {
      window.location.reload()
    }
  })
  void auth.start()
  // The administrator may have changed this account meanwhile.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void auth.refresh()
  })
}

let listening = false

/** Loads the stored plan and starts saving changes. Call once at startup, and again to
 *  retry when the plan could not be read; resolves when the app can be shown or the
 *  attempt failed. */
export async function startPersistence(): Promise<void> {
  await saver.start()
  if (saver.getStatus() !== 'unreachable') void sayWhenAnotherVersionOpened()
  if (listening || typeof window === 'undefined' || saver.getStatus() === 'unreachable') return
  listening = true
  // Do not lose the last edit when the tab is closed within the debounce window.
  window.addEventListener('pagehide', () => void saver.flush())
  if (planStorage.where !== 'database') return
  // A save to the database may not finish once the page is gone: ask before leaving.
  window.addEventListener('beforeunload', (event) => {
    if (saver.hasUnsaved()) event.preventDefault()
  })
  // Coming back to the window: pick up what others saved meanwhile.
  const pull = () => {
    if (document.visibilityState !== 'visible') return
    void saver.pullNewer().then((pulled) => {
      if (pulled) toast('Loaded the latest plan, saved by someone else.')
    })
  }
  document.addEventListener('visibilitychange', pull)
  window.addEventListener('focus', pull)
}
