import { useSyncExternalStore } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { supabase } from './supabase'

/* Who is signed in, with the shared database. Anyone can make an account with an address
   at the company and a password of their own. No mail is sent, so nothing proves the
   address is theirs: a new account opens nothing until the administrator lets it in. The
   administrator also decides who may change the plan, and can block or remove an account
   (see supabase/migrations/20261208000000_accounts.sql, which is what enforces all of
   this: the app only follows it).

   Without Supabase there is no sign-in: the plan is in this browser and its owner's. */

/** Addresses that can have an account. The database checks the same. */
export const SIGN_IN_DOMAIN = 'baloise.be'

/** The shortest password the app takes. Supabase has a minimum of its own as well. */
export const PASSWORD_MIN = 10

/** 'pending': waiting for the administrator, opens nothing. */
export type Role = 'pending' | 'viewer' | 'editor' | 'admin'

export interface Account {
  userId: string
  email: string
  role: Role
  blocked: boolean
  /** When the account was made, as an ISO date. */
  createdAt: string
}

export type SessionState =
  /** Finding out who is signed in; nothing is shown yet. */
  | { status: 'loading' }
  /** `notice` says why, when that is not simply that nobody signed in yet. */
  | { status: 'signedOut'; notice: string | null }
  /** Someone is signed in, but their account could not be read. */
  | { status: 'unreachable' }
  | { status: 'signedIn'; account: Account }

/** What signing in needs from the outside. */
export interface AuthBackend {
  /** Who is signed in in this browser, or null. */
  user(): Promise<{ id: string; email: string } | null>
  /** Calls the listener whenever someone signed in or out, in this window or another. */
  onChange(listener: () => void): void
  signIn(email: string, password: string): Promise<void>
  /** Makes the account and signs in. False when the account was made but nobody is signed
   *  in: Supabase still wants the address confirmed by mail, which this app does not use. */
  signUp(email: string, password: string): Promise<boolean>
  /** In this browser only. */
  signOut(): Promise<void>
  account(userId: string): Promise<Account | null>
  /** Every account; for the administrator. */
  accounts(): Promise<Account[]>
  /** False when no account was changed: it is gone, or this user may not change it. */
  change(userId: string, patch: { role?: Role; blocked?: boolean }): Promise<boolean>
  /** Removes the account, user and all. False when it was not there. */
  remove(userId: string): Promise<boolean>
}

/** Signing in or changing an account was refused; the message says why, in plain words. */
export class SessionRefused extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SessionRefused'
  }
}

export interface Session {
  getState(): SessionState
  subscribe(listener: () => void): () => void
  /** Finds out who is signed in. Call once at startup, and again after 'unreachable'. */
  start(): Promise<void>
  /** Rejects with `SessionRefused`. */
  signIn(email: string, password: string): Promise<void>
  /** Makes an account and signs in. Rejects with `SessionRefused`. */
  signUp(email: string, password: string): Promise<void>
  signOut(): Promise<void>
  /** Reads the account again: the administrator may have changed it. */
  refresh(): Promise<void>
  /** Whether whoever is signed in may open the plan at all. */
  canOpen(): boolean
  /** Whether whoever is signed in may change the plan. */
  canEdit(): boolean
  isAdmin(): boolean
  accounts(): Promise<Account[]>
  setRole(userId: string, role: Role): Promise<void>
  setBlocked(userId: string, blocked: boolean): Promise<void>
  /** Removes an account: its owner can make it again, with a new password. */
  remove(userId: string): Promise<void>
}

/** Whether the account opens the plan: let in by the administrator, and not blocked. */
export const letIn = (account: Account): boolean => !account.blocked && account.role !== 'pending'

export const normalizeEmail = (email: string): string => email.trim().toLowerCase()

/** Whether the address can have an account. */
export function allowedEmail(email: string): boolean {
  return new RegExp(`^[^@\\s]+@${SIGN_IN_DOMAIN.replace(/\./g, '\\.')}$`).test(normalizeEmail(email))
}

const NOT_ALLOWED = `Only addresses at ${SIGN_IN_DOMAIN} can have an account.`
const ACCOUNT_GONE = 'This account is not there any more.'
const NO_CONNECTION = 'That did not work. Check the connection and try again.'

interface BackendError {
  status?: number
  code?: string
  message?: string
}

const tooMany = ({ status, code }: BackendError) => status === 429 || Boolean(code?.includes('rate_limit'))
const TOO_MANY = 'Too many tries. Wait a minute and try again.'

/** Why signing in did not work, as far as the answer tells. */
function signInRefusal(error: unknown): string {
  const answer = (error ?? {}) as BackendError
  if (tooMany(answer)) return TOO_MANY
  if (answer.code === 'email_not_confirmed') return CONFIRMATION_ON
  if (answer.code === 'user_banned') return 'This account was blocked. Ask the administrator.'
  if (answer.code === 'invalid_credentials' || answer.status === 400) {
    return 'The address or the password is not right. No account yet? Make one first.'
  }
  return NO_CONNECTION
}

const CONFIRMATION_ON =
  'The account is there, but Supabase wants the address confirmed by mail. The administrator has to turn off "Confirm email" in Supabase.'

/** Why the account was not made. */
function signUpRefusal(error: unknown): string {
  const answer = (error ?? {}) as BackendError
  const message = answer.message ?? ''
  if (tooMany(answer)) return TOO_MANY
  if (answer.code === 'user_already_exists' || /already registered/i.test(message)) {
    return 'There is an account for this address already. Sign in instead. Forgot the password? Ask the administrator to remove the account, then make it again.'
  }
  if (answer.code === 'weak_password') return `That password is too easy to guess. Take a longer one, with at least ${PASSWORD_MIN} characters.`
  // The database refuses addresses from elsewhere when the account is made.
  if (/database error/i.test(message)) return NOT_ALLOWED
  if (answer.code === 'signup_disabled') return 'Making new accounts is turned off. Ask the administrator.'
  return NO_CONNECTION
}

export function createSession(backend: AuthBackend): Session {
  let state: SessionState = { status: 'loading' }
  const listeners = new Set<() => void>()
  let listening = false
  /** The newest reading wins: an older one that answers late changes nothing. */
  let reading = 0

  function setState(next: SessionState) {
    state = next
    for (const listener of [...listeners]) listener()
  }

  async function read(notice: string | null = null): Promise<void> {
    const mine = ++reading
    let next: SessionState
    try {
      const user = await backend.user()
      if (!user) {
        next = { status: 'signedOut', notice }
      } else {
        const account = await backend.account(user.id)
        if (account) {
          next = { status: 'signedIn', account }
        } else {
          // The user was removed, in Supabase: what this browser kept is worth nothing.
          await backend.signOut().catch(() => undefined)
          next = { status: 'signedOut', notice: ACCOUNT_GONE }
        }
      }
    } catch (error) {
      console.warn('Could not read who is signed in.', error)
      // A failed look at an account that was read before changes nothing.
      if (mine !== reading || state.status === 'signedIn') return
      next = { status: 'unreachable' }
    }
    if (mine !== reading) return
    const same =
      state.status === 'signedIn' &&
      next.status === 'signedIn' &&
      state.account.userId === next.account.userId &&
      state.account.role === next.account.role &&
      state.account.blocked === next.account.blocked
    if (!same) setState(next)
  }

  const refuseUnlessAdmin = () => {
    if (!(state.status === 'signedIn' && state.account.role === 'admin' && !state.account.blocked)) {
      throw new SessionRefused('Only the administrator can change accounts.')
    }
  }

  const GONE = 'This account could not be changed. It may be gone.'

  const refuseOwn = (userId: string) => {
    refuseUnlessAdmin()
    if (state.status === 'signedIn' && state.account.userId === userId) {
      throw new SessionRefused('You cannot change your own account: there must always be an administrator.')
    }
  }

  async function change(userId: string, patch: { role?: Role; blocked?: boolean }): Promise<void> {
    refuseOwn(userId)
    if (!(await backend.change(userId, patch))) throw new SessionRefused(GONE)
  }

  return {
    getState: () => state,

    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    async start() {
      if (!listening) {
        listening = true
        // Signed in or out in another window, or a session that ran out: follow it here.
        backend.onChange(() => void read())
      }
      if (state.status !== 'loading') setState({ status: 'loading' })
      await read()
    },

    async signIn(email, password) {
      try {
        await backend.signIn(normalizeEmail(email), password)
      } catch (error) {
        console.warn('Could not sign in.', error)
        throw new SessionRefused(signInRefusal(error))
      }
      await read()
    },

    async signUp(email, password) {
      const address = normalizeEmail(email)
      if (!allowedEmail(address)) throw new SessionRefused(NOT_ALLOWED)
      if (password.length < PASSWORD_MIN) {
        throw new SessionRefused(`Take a password of at least ${PASSWORD_MIN} characters.`)
      }
      let signedIn: boolean
      try {
        signedIn = await backend.signUp(address, password)
      } catch (error) {
        console.warn('Could not make the account.', error)
        throw new SessionRefused(signUpRefusal(error))
      }
      if (!signedIn) throw new SessionRefused(CONFIRMATION_ON)
      await read()
    },

    async signOut() {
      await backend.signOut()
      await read()
    },

    refresh: () => (state.status === 'signedIn' ? read() : Promise.resolve()),

    canOpen: () => state.status === 'signedIn' && letIn(state.account),
    canEdit: () =>
      state.status === 'signedIn' && !state.account.blocked && (state.account.role === 'editor' || state.account.role === 'admin'),
    isAdmin: () => state.status === 'signedIn' && !state.account.blocked && state.account.role === 'admin',

    async accounts() {
      refuseUnlessAdmin()
      const all = await backend.accounts()
      return all.sort((a, b) => a.email.localeCompare(b.email))
    },

    setRole: (userId, role) => change(userId, { role }),
    setBlocked: (userId, blocked) => change(userId, { blocked }),

    async remove(userId) {
      refuseOwn(userId)
      if (!(await backend.remove(userId))) throw new SessionRefused(GONE)
    },
  }
}

// ---------------------------------------------------------------------------
// Supabase
// ---------------------------------------------------------------------------

const TABLE = 'accounts'
const COLUMNS = 'user_id, email, role, blocked, created_at'

interface AccountRow {
  user_id: string
  email: string
  role: string
  blocked: boolean
  created_at: string
}

const ROLES: readonly string[] = ['pending', 'viewer', 'editor', 'admin']

function toAccount(row: AccountRow): Account {
  return {
    userId: row.user_id,
    email: row.email,
    // A role this app does not know yet opens nothing.
    role: ROLES.includes(row.role) ? (row.role as Role) : 'pending',
    blocked: row.blocked,
    createdAt: row.created_at,
  }
}

/** Signing in with Supabase, and its accounts table. */
export function supabaseAuth(client: SupabaseClient): AuthBackend {
  return {
    async user() {
      const { data, error } = await client.auth.getSession()
      if (error) throw error
      const user = data.session?.user
      return user?.email ? { id: user.id, email: user.email } : null
    },

    onChange(listener) {
      client.auth.onAuthStateChange((event) => {
        // A refreshed token is the same person. And not from inside this call: Supabase
        // holds a lock here, and reading the account would wait for it for ever.
        if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') setTimeout(listener, 0)
      })
    },

    async signIn(email, password) {
      const { error } = await client.auth.signInWithPassword({ email, password })
      if (error) throw error
    },

    async signUp(email, password) {
      const { data, error } = await client.auth.signUp({ email, password })
      if (error) throw error
      return data.session !== null
    },

    async signOut() {
      const { error } = await client.auth.signOut({ scope: 'local' })
      if (error) throw error
    },

    async account(userId) {
      const { data, error } = await client.from(TABLE).select(COLUMNS).eq('user_id', userId).maybeSingle()
      if (error) throw error
      return data ? toAccount(data as AccountRow) : null
    },

    async accounts() {
      const { data, error } = await client.from(TABLE).select(COLUMNS)
      if (error) throw error
      return ((data ?? []) as AccountRow[]).map(toAccount)
    },

    async change(userId, patch) {
      const { data, error } = await client.from(TABLE).update(patch).eq('user_id', userId).select('user_id')
      if (error) throw error
      return (data ?? []).length > 0
    },

    async remove(userId) {
      const { data, error } = await client.rpc('account_remove', { target: userId })
      if (error) throw error
      return data === true
    },
  }
}

// ---------------------------------------------------------------------------
// The one in use
// ---------------------------------------------------------------------------

/** Who is signed in; null without Supabase, where nobody signs in. */
export const session: Session | null = supabase
  ? createSession(supabaseAuth(supabase)) : null

const never = () => () => undefined
const nobody = () => null

/** Who is signed in, for a view; null without Supabase. */
export function useSessionState(): SessionState | null {
  return useSyncExternalStore(session?.subscribe ?? never, session?.getState ?? nobody, session?.getState ?? nobody)
}
