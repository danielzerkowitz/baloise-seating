import { useEffect, useRef, useState } from 'react'
import {
  dispatch,
  keepMyPlan,
  loadLatestPlan,
  redo,
  savedIn,
  undo,
  useCanEdit,
  useHistory,
  useProject,
  useSaveStatus,
  versions,
  VIEW_ONLY_HELP,
} from '../../state/store'
import { setUi, useUi, type View } from '../../state/ui'
import { IconRedo, IconUndo, IconWarning } from '../icons'
import { Segmented, toast } from '../primitives'
import { FileMenu } from './FileMenu'
import { StatusSummary } from './StatusSummary'
import './shell.css'

const VIEWS: { value: View; label: string }[] = [
  { value: 'plan', label: 'Plan' },
  { value: 'teams', label: 'Teams and days' },
  { value: 'floors', label: 'Floors' },
]

const ON_MAC = typeof navigator !== 'undefined' && /Mac/.test(`${navigator.platform} ${navigator.userAgent}`)
/** The key that goes with Z for undo, as it is written on the keyboard. */
const MODIFIER = ON_MAC ? 'Cmd' : 'Ctrl'
const MODIFIER_KEY = ON_MAC ? 'Meta' : 'Control'

const NOT_SAVED_HELP: Record<typeof savedIn, string> = {
  browser: 'This browser does not allow storing the plan. Export a plan file to keep your work.',
  database:
    'The database cannot be reached. Your changes stay in this window and are saved once it is back. Keep the window open, or export a plan file.',
}

const CONFLICT_HELP =
  'Someone else saved the plan since you opened it. Load theirs (your latest changes are dropped) or keep yours (theirs are overwritten).'

const LOAD_THEIRS_FAILED =
  'Their version could not be opened. If it was saved by a newer version of the planner, reload the page first.'
const KEEP_MINE_FAILED = 'The database cannot be reached right now. Nothing was changed; try again in a moment.'

/** After a conflict: take theirs or keep mine. */
function ConflictChoice() {
  const [busy, setBusy] = useState(false)
  const choose = (pick: () => Promise<void>, failed: string) => {
    setBusy(true)
    pick()
      .catch((error: unknown) => {
        console.warn(error)
        toast(failed)
      })
      .finally(() => setBusy(false))
  }
  return (
    <span className="shell-conflict">
      <span className="badge badge--error" title={CONFLICT_HELP}>
        <IconWarning />
        Changed elsewhere
        <span className="visually-hidden">. {CONFLICT_HELP}</span>
      </span>
      <button type="button" className="btn btn--sm" disabled={busy} onClick={() => choose(loadLatestPlan, LOAD_THEIRS_FAILED)}>
        Load theirs
      </button>
      <button type="button" className="btn btn--sm" disabled={busy} onClick={() => choose(keepMyPlan, KEEP_MINE_FAILED)}>
        Keep mine
      </button>
    </span>
  )
}

/** Says whether the plan is kept, and where. */
function SaveStatus() {
  const status = useSaveStatus()
  const canEdit = useCanEdit()
  const help = NOT_SAVED_HELP[savedIn]
  /* Once storing has failed, say so until a save succeeds: every further edit tries again,
     and showing "Saving" in between would look as if it worked. */
  const [failed, setFailed] = useState(status === 'failed')
  const explained = useRef(false)

  useEffect(() => {
    if (status === 'saved') {
      setFailed(false)
      explained.current = false
    } else if (status === 'failed') {
      setFailed(true)
      // The badge explains itself only on hover, so say it once in full as well.
      if (!explained.current) toast(help)
      explained.current = true
    } else if (status === 'conflict') {
      toast(CONFLICT_HELP)
    }
  }, [status, help])

  if (!canEdit) {
    return (
      <span className="badge badge--quiet" title={VIEW_ONLY_HELP}>
        View only
        <span className="visually-hidden">. {VIEW_ONLY_HELP}</span>
      </span>
    )
  }
  if (status === 'conflict') return <ConflictChoice />
  if (failed) {
    return (
      <span className="badge badge--warning" title={help}>
        <IconWarning />
        Not saved
        <span className="visually-hidden">. {help}</span>
      </span>
    )
  }
  if (status === 'loading' || status === 'unreachable') return null
  const saved = savedIn === 'database' ? 'Saved online' : 'Saved in this browser'
  return <span className="shell-save-text small muted">{status === 'saving' ? 'Saving' : saved}</span>
}

const NOT_CURRENT_HELP =
  'This is not the current version: others who open the planner see another one. See File, Versions.'

/** Says so when the version on screen is not the one that opens for everyone. */
function VersionNote() {
  const [notCurrent, setNotCurrent] = useState(false)
  useEffect(() => {
    let gone = false
    const read = () =>
      void versions
        ?.opened()
        .then((opened) => {
          if (!gone) setNotCurrent(!opened.current)
        })
        .catch(() => undefined)
    read()
    // Making a version current happens in a dialog: look again when it is closed.
    window.addEventListener('focusin', read)
    return () => {
      gone = true
      window.removeEventListener('focusin', read)
    }
  }, [])
  if (!notCurrent) return null
  return (
    <span className="badge badge--quiet shell-version" title={NOT_CURRENT_HELP}>
      Not current
      <span className="visually-hidden">. {NOT_CURRENT_HELP}</span>
    </span>
  )
}

/** The bar on top: which plan this is, the three views, how the plan stands, undo and redo,
 *  and the File menu. */
export function TopBar() {
  const project = useProject()
  const ui = useUi()
  const history = useHistory()
  const canEdit = useCanEdit()

  return (
    <header className="shell-bar">
      {/* Everything but the File menu scrolls sideways when the window is narrow. The menu
          stays outside, or the scrolling box would cut off its list. */}
      <div className="shell-scroll">
        <div className="shell-start">
          <h1 className="shell-product">Team day planner</h1>
          <input
            className="shell-plan-name"
            aria-label="Plan name"
            placeholder="Plan name"
            value={project.name}
            maxLength={80}
            spellCheck={false}
            autoComplete="off"
            readOnly={!canEdit}
            title={canEdit ? undefined : VIEW_ONLY_HELP}
            onChange={(e) => dispatch({ type: 'project/rename', name: e.target.value }, { coalesce: 'plan-name' })}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
            }}
          />
          {versions ? <VersionNote /> : null}
        </div>

        <Segmented label="View" options={VIEWS} value={ui.view} onChange={(view) => setUi({ view })} />

        <div className="shell-end">
          <StatusSummary />
          <div className="shell-history">
            <button
              type="button"
              className="btn btn--ghost btn--icon"
              aria-label="Undo"
              aria-keyshortcuts={`${MODIFIER_KEY}+Z`}
              title={`Undo (${MODIFIER}+Z)`}
              disabled={!history.canUndo}
              onClick={undo}
            >
              <IconUndo />
            </button>
            <button
              type="button"
              className="btn btn--ghost btn--icon"
              aria-label="Redo"
              aria-keyshortcuts={`${MODIFIER_KEY}+Shift+Z`}
              title={`Redo (${MODIFIER}+Shift+Z)`}
              disabled={!history.canRedo}
              onClick={redo}
            >
              <IconRedo />
            </button>
          </div>
          <SaveStatus />
        </div>
      </div>

      <div className="shell-file">
        <FileMenu />
      </div>
    </header>
  )
}
