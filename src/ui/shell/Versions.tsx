import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { LIMITS } from '../../domain/limits'
import {
  UnsavedChanges,
  useCanEdit,
  VersionRefused,
  VersionsNotSetUp,
  VIEW_ONLY_HELP,
  type PlanSummary,
  type Versions,
} from '../../state/store'
import { IconTrash } from '../icons'
import { Dialog, toast } from '../primitives'

/* Versions of the plan: a whole plan each (floors, teams, seating), so a new quarter can be
   planned while the running one stays as it is. Only with the shared database. */

const NOT_SET_UP =
  'The database is not ready for versions yet. Run supabase/migrations/20261202000000_plan_versions.sql in the Supabase SQL editor, then reload.'
const UNSAVED = 'Your latest changes could not be saved yet, so nothing was changed. Try again once the plan is saved.'
const UNREACHABLE = 'The database cannot be reached right now. Nothing was changed; try again in a moment.'

/** Why something with versions did not work, in the planner's words. */
function reason(error: unknown): string {
  if (error instanceof VersionsNotSetUp) return NOT_SET_UP
  if (error instanceof UnsavedChanges) return UNSAVED
  if (error instanceof VersionRefused) return error.message
  console.warn(error)
  return UNREACHABLE
}

const nameOf = (plan: PlanSummary) => plan.name.trim() || 'Unnamed plan'

const WHEN = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

function changed(plan: PlanSummary): string {
  const date = new Date(plan.updatedAt)
  return Number.isNaN(date.getTime()) ? '' : `Changed ${WHEN.format(date)}`
}

// ---------------------------------------------------------------------------
// Save as new version
// ---------------------------------------------------------------------------

/** Asks for a name, saves the plan on screen as a new version under it and opens that. */
export function SaveAsDialog(props: { versions: Versions; open: boolean; onClose: () => void; planName: string }) {
  const { versions, open, onClose, planName } = props
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    setName(planName)
    setError(null)
    setBusy(false)
    // Ready to type over: the new version needs a name of its own.
    requestAnimationFrame(() => input.current?.select())
  }, [open, planName])

  const save = (event: FormEvent) => {
    event.preventDefault()
    if (busy || !name.trim()) return
    setBusy(true)
    setError(null)
    // On success the page loads again on the new version; there is nothing left to do here.
    versions.saveAs(name).catch((problem: unknown) => {
      setError(reason(problem))
      setBusy(false)
    })
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Save as new version"
      initialFocus={input}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="save-as-version" className="btn btn--primary" disabled={busy || !name.trim()}>
            {busy ? 'Saving' : 'Save and open'}
          </button>
        </>
      }
    >
      <form id="save-as-version" className="stack" onSubmit={save}>
        <label className="field">
          <span className="field__label">Name of the new version</span>
          <input
            ref={input}
            className="input"
            value={name}
            maxLength={LIMITS.name}
            spellCheck={false}
            autoComplete="off"
            placeholder="2027 Q1"
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <p className="muted small">
          The new version is a copy of this plan: floors, teams, team days and seats. It opens right away, and what
          you change in it leaves this version as it is. Others keep seeing the current version until you make the
          new one current under File, Versions.
        </p>
        {error ? (
          <p className="note note--error" role="alert">
            {error}
          </p>
        ) : null}
      </form>
    </Dialog>
  )
}

// ---------------------------------------------------------------------------
// The list of versions
// ---------------------------------------------------------------------------

function VersionRow(props: {
  plan: PlanSummary
  openId: string | null
  busy: boolean
  canEdit: boolean
  versions: Versions
  act: Act
}) {
  const { plan, openId, busy, canEdit, versions, act } = props
  const name = nameOf(plan)
  const isOpen = plan.id === openId
  const cannotDelete = !canEdit
    ? VIEW_ONLY_HELP
    : plan.current
    ? 'The current version cannot be deleted. Make another version current first.'
    : isOpen
      ? 'The version you have open cannot be deleted. Open another one first.'
      : null
  return (
    <li className="versions__row">
      <div className="versions__what">
        <span className="versions__name">
          <span className="truncate">{name}</span>
          {plan.current ? <span className="badge badge--ok">Current</span> : null}
          {isOpen ? <span className="badge badge--quiet">Open here</span> : null}
        </span>
        <span className="muted small">{changed(plan)}</span>
      </div>
      {isOpen ? null : (
        <button
          type="button"
          className="btn btn--sm"
          disabled={busy}
          aria-label={`Open ${name}`}
          onClick={() => act(() => versions.openVersion(plan.id), null)}
        >
          Open
        </button>
      )}
      {plan.current ? null : (
        <button
          type="button"
          className="btn btn--sm"
          disabled={busy || !canEdit}
          title={canEdit ? undefined : VIEW_ONLY_HELP}
          aria-label={`Make ${name} the current version`}
          onClick={() => act(() => versions.makeCurrent(plan.id), `${name} is now the current version`)}
        >
          Make current
        </button>
      )}
      <button
        type="button"
        className="btn btn--ghost btn--icon btn--sm"
        aria-label={`Delete ${name}`}
        title={cannotDelete ?? 'Delete version'}
        disabled={busy || cannotDelete !== null}
        onClick={() => act(() => versions.remove(plan.id), `Deleted ${name}. It can be restored from the deleted versions.`)}
      >
        <IconTrash />
      </button>
    </li>
  )
}

/** Runs a change and reads the list again; `done` is what to say when it worked. */
type Act = (change: () => Promise<void>, done: string | null) => void

/** Every version: open one, make one the current version, delete and restore. */
export function VersionsDialog(props: { versions: Versions; open: boolean; onClose: () => void; onSaveAs: () => void }) {
  const { versions, open, onClose, onSaveAs } = props
  const [plans, setPlans] = useState<PlanSummary[] | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const done = useRef<HTMLButtonElement>(null)
  const canEdit = useCanEdit()

  const read = useCallback(async () => {
    try {
      const [list, opened] = await Promise.all([versions.list(), versions.opened()])
      setPlans(list)
      setOpenId(opened.id)
      setError(null)
    } catch (problem) {
      setError(reason(problem))
    }
  }, [versions])

  useEffect(() => {
    if (!open) return
    setPlans(null)
    setError(null)
    void read()
  }, [open, read])

  const act: Act = (change, said) => {
    setBusy(true)
    change()
      .then(async () => {
        if (said) toast(said)
        await read()
      })
      .catch((problem: unknown) => toast(reason(problem)))
      .finally(() => setBusy(false))
  }

  const live = plans?.filter((plan) => !plan.deleted) ?? []
  const deleted = plans?.filter((plan) => plan.deleted) ?? []

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Versions"
      wide
      initialFocus={done}
      footer={
        <>
          <button type="button" className="btn" disabled={!canEdit} title={canEdit ? undefined : VIEW_ONLY_HELP} onClick={onSaveAs}>
            Save as new version
          </button>
          <button ref={done} type="button" className="btn btn--primary" onClick={onClose}>
            Done
          </button>
        </>
      }
    >
      <div className="stack stack--loose versions">
        <p className="muted small">
          Every version is a plan of its own, with its own floors, teams and seats. The current version is the one
          that opens for everyone who uses the link to the planner; the link of any other version opens that
          version.
        </p>

        {error ? (
          <p className="note note--error" role="alert">
            {error}
          </p>
        ) : plans === null ? (
          <p className="small" aria-busy="true">
            Reading the versions
          </p>
        ) : (
          <>
            <ul className="versions__list" aria-label="Versions">
              {live.map((plan) => (
                <VersionRow
                  key={plan.id}
                  plan={plan}
                  openId={openId}
                  busy={busy}
                  canEdit={canEdit}
                  versions={versions}
                  act={act}
                />
              ))}
            </ul>

            {deleted.length > 0 ? (
              <details className="versions__deleted">
                <summary className="small">Deleted versions ({deleted.length})</summary>
                <ul className="versions__list" aria-label="Deleted versions">
                  {deleted.map((plan) => (
                    <li className="versions__row" key={plan.id}>
                      <div className="versions__what">
                        <span className="versions__name">
                          <span className="truncate">{nameOf(plan)}</span>
                        </span>
                        <span className="muted small">{changed(plan)}</span>
                      </div>
                      <button
                        type="button"
                        className="btn btn--sm"
                        disabled={busy || !canEdit}
                        title={canEdit ? undefined : VIEW_ONLY_HELP}
                        aria-label={`Restore ${nameOf(plan)}`}
                        onClick={() => act(() => versions.restore(plan.id), `Restored ${nameOf(plan)}`)}
                      >
                        Restore
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </>
        )}
      </div>
    </Dialog>
  )
}
