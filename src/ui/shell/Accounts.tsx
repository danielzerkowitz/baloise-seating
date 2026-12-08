import { useCallback, useEffect, useRef, useState } from 'react'
import { SIGN_IN_DOMAIN, SessionRefused, type Account, type Role, type Session } from '../../state/session'
import { IconTrash } from '../icons'
import { Dialog, toast } from '../primitives'

/* The accounts, for the administrator: who may change the plan, and who is blocked. */

const ROLES: { value: Role; label: string }[] = [
  { value: 'pending', label: 'Waiting' },
  { value: 'viewer', label: 'Can view' },
  { value: 'editor', label: 'Can edit' },
  { value: 'admin', label: 'Administrator' },
]

const reason = (error: unknown): string => {
  if (error instanceof SessionRefused) return error.message
  console.warn(error)
  return 'The database cannot be reached right now. Nothing was changed; try again in a moment.'
}

const SINCE = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

function since(account: Account): string {
  const date = new Date(account.createdAt)
  return Number.isNaN(date.getTime()) ? '' : `Since ${SINCE.format(date)}`
}

export function AccountsDialog(props: { session: Session; open: boolean; onClose: () => void }) {
  const { session, open, onClose } = props
  const [accounts, setAccounts] = useState<Account[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState<Account | null>(null)
  const done = useRef<HTMLButtonElement>(null)
  const state = session.getState()
  const ownId = state.status === 'signedIn' ? state.account.userId : null

  const read = useCallback(async () => {
    try {
      // Who waits to be let in comes first.
      const all = await session.accounts()
      setAccounts([...all.filter((a) => a.role === 'pending'), ...all.filter((a) => a.role !== 'pending')])
      setError(null)
    } catch (problem) {
      setError(reason(problem))
    }
  }, [session])

  useEffect(() => {
    if (!open) return
    setAccounts(null)
    setError(null)
    void read()
  }, [open, read])

  const act = (change: () => Promise<void>, said: string) => {
    setBusy(true)
    change()
      .then(() => toast(said))
      .catch((problem: unknown) => toast(reason(problem)))
      // Also after a failure: the list then shows what is really stored.
      .then(read)
      .finally(() => setBusy(false))
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Accounts"
      wide
      initialFocus={done}
      footer={
        <button ref={done} type="button" className="btn btn--primary" onClick={onClose}>
          Done
        </button>
      }
    >
      <div className="stack stack--loose">
        <p className="muted small">
          Anyone can make an account with an address at {SIGN_IN_DOMAIN}, and nothing proves the address is theirs:
          let in only who you know just made one. A waiting or blocked account cannot open the plan. Removing an
          account is for a forgotten password: its owner can then make it again. A change counts from the next
          time that person opens or comes back to the planner.
        </p>

        {error ? (
          <p className="note note--error" role="alert">
            {error}
          </p>
        ) : accounts === null ? (
          <p className="small" aria-busy="true">
            Reading the accounts
          </p>
        ) : (
          <ul className="versions__list" aria-label="Accounts">
            {accounts.map((account) => {
              const own = account.userId === ownId
              return (
                <li className="versions__row" key={account.userId}>
                  <div className="versions__what">
                    <span className="versions__name">
                      <span className="truncate">{account.email}</span>
                      {own ? <span className="badge badge--quiet">You</span> : null}
                      {account.role === 'pending' ? <span className="badge badge--warning">Waiting</span> : null}
                      {account.blocked ? <span className="badge badge--error">Blocked</span> : null}
                    </span>
                    <span className="muted small">{since(account)}</span>
                  </div>
                  <select
                    className="select select--sm accounts__role"
                    aria-label={`What ${account.email} can do`}
                    value={account.role}
                    disabled={busy || own}
                    title={own ? 'You cannot change your own account: there must always be an administrator.' : undefined}
                    onChange={(e) => {
                      const role = e.target.value as Role
                      const label = ROLES.find((r) => r.value === role)?.label.toLowerCase() ?? role
                      act(() => session.setRole(account.userId, role), `${account.email}: ${label}`)
                    }}
                  >
                    {ROLES.map((role) => (
                      <option key={role.value} value={role.value}>
                        {role.label}
                      </option>
                    ))}
                  </select>
                  {own ? null : (
                    <button
                      type="button"
                      className="btn btn--sm"
                      disabled={busy}
                      aria-label={`${account.blocked ? 'Unblock' : 'Block'} ${account.email}`}
                      onClick={() =>
                        act(
                          () => session.setBlocked(account.userId, !account.blocked),
                          account.blocked ? `Unblocked ${account.email}` : `Blocked ${account.email}`,
                        )
                      }
                    >
                      {account.blocked ? 'Unblock' : 'Block'}
                    </button>
                  )}
                  {own ? null : (
                    <button
                      type="button"
                      className="btn btn--ghost btn--icon btn--sm"
                      aria-label={`Remove ${account.email}`}
                      title="Remove account"
                      disabled={busy}
                      onClick={() => setRemoving(account)}
                    >
                      <IconTrash />
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </div>

      <Dialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title="Remove this account?"
        footer={
          <>
            <button type="button" className="btn" onClick={() => setRemoving(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn--danger"
              onClick={() => {
                const account = removing
                setRemoving(null)
                if (account) act(() => session.remove(account.userId), `Removed ${account.email}`)
              }}
            >
              Remove
            </button>
          </>
        }
      >
        <p>
          {removing?.email} can no longer sign in. They can make the account again, with a new password, and then
          wait to be let in again.
        </p>
      </Dialog>
    </Dialog>
  )
}
