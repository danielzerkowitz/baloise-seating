import { useState, type FormEvent } from 'react'
import { PASSWORD_MIN, SIGN_IN_DOMAIN, SessionRefused, type Session } from '../../state/session'
import { Field } from '../primitives'
import './shell.css'

/* Signing in, with the shared database: an address at the company and a password of one's
   own. A new account then waits for the administrator. */

const reason = (error: unknown): string =>
  error instanceof SessionRefused ? error.message : 'That did not work. Check the connection and try again.'

/** A page instead of the app. */
function Page(props: { title: string; alert?: boolean; children: React.ReactNode }) {
  return (
    <div className="app app--loading" role={props.alert ? 'alert' : undefined}>
      <div className="empty signin">
        <h1 className="empty__title">{props.title}</h1>
        {props.children}
      </div>
    </div>
  )
}

/** The page while nobody is signed in: sign in, or make an account. */
export function SignIn(props: { session: Session; notice?: string | null }) {
  const { session } = props
  const [mode, setMode] = useState<'in' | 'new'>('in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const making = mode === 'new'

  const differ = making && repeat !== '' && repeat !== password
  const ready =
    email.trim() !== '' && password !== '' && (!making || (password.length >= PASSWORD_MIN && repeat === password))

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!ready) return
    setBusy(true)
    setError(null)
    ;(making ? session.signUp(email, password) : session.signIn(email, password))
      .catch((problem: unknown) => setError(reason(problem)))
      .finally(() => setBusy(false))
  }

  const switchTo = (next: 'in' | 'new') => {
    setMode(next)
    setError(null)
    setRepeat('')
  }

  return (
    <Page title="Team day planner">
      <form className="stack signin__form" onSubmit={submit}>
        <p className="empty__text">
          {making
            ? `Make an account with your address at ${SIGN_IN_DOMAIN} and a password of your own. The administrator of the planner then lets you in.`
            : `Sign in with your address at ${SIGN_IN_DOMAIN}.`}
        </p>
        {props.notice ? <p className="note note--warning">{props.notice}</p> : null}
        <Field label="Email address">
          {({ id }) => (
            <input
              id={id}
              className="input"
              type="email"
              name="email"
              autoComplete="username"
              autoFocus
              required
              placeholder={`name@${SIGN_IN_DOMAIN}`}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          )}
        </Field>
        <Field
          label="Password"
          hint={
            making
              ? `At least ${PASSWORD_MIN} characters. Not the password of your Baloise account. There is no way to get a forgotten one back: the administrator can only remove the account, so you can make it again.`
              : undefined
          }
        >
          {({ id, describedBy }) => (
            <input
              id={id}
              className="input"
              type="password"
              name="password"
              autoComplete={making ? 'new-password' : 'current-password'}
              required
              minLength={making ? PASSWORD_MIN : undefined}
              value={password}
              aria-describedby={describedBy}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
        </Field>
        {making ? (
          <Field label="Password, once more" error={differ ? 'The two passwords are not the same.' : null}>
            {({ id, describedBy, invalid }) => (
              <input
                id={id}
                className="input"
                type="password"
                name="password-repeat"
                autoComplete="new-password"
                required
                value={repeat}
                aria-describedby={describedBy}
                aria-invalid={invalid}
                onChange={(e) => setRepeat(e.target.value)}
              />
            )}
          </Field>
        ) : null}
        {error ? (
          <p className="note note--error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="row row--wrap">
          <button type="submit" className="btn btn--primary" disabled={busy || !ready}>
            {making ? 'Make the account' : 'Sign in'}
          </button>
          <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => switchTo(making ? 'in' : 'new')}>
            {making ? 'I have an account' : 'Make an account'}
          </button>
        </div>
      </form>
    </Page>
  )
}

const signOut = (session: Session) => void session.signOut().catch(() => undefined)

/** The page for an account the administrator has not let in yet. */
export function Waiting(props: { session: Session; email: string }) {
  const [checked, setChecked] = useState(false)
  return (
    <Page title="Your account is waiting">
      <p className="empty__text">
        The account for {props.email} is made. The administrator of the planner has to let you in before you can
        open the plan: tell them you made it.
      </p>
      {checked ? (
        <p className="note" role="status">
          Not yet.
        </p>
      ) : null}
      <div className="row">
        <button
          type="button"
          className="btn btn--primary"
          onClick={() => {
            setChecked(false)
            void props.session.refresh().then(() => setChecked(true))
          }}
        >
          Check again
        </button>
        <button type="button" className="btn" onClick={() => signOut(props.session)}>
          Sign out
        </button>
      </div>
    </Page>
  )
}

/** The page for an account the administrator blocked. */
export function Blocked(props: { session: Session; email: string }) {
  return (
    <Page title="This account is blocked" alert>
      <p className="empty__text">
        {props.email} cannot open the plan. Ask the administrator of the planner if you think that is a mistake.
      </p>
      <button type="button" className="btn" onClick={() => signOut(props.session)}>
        Sign out
      </button>
    </Page>
  )
}
