import { describe, expect, it } from 'vitest'
import { SessionRefused, allowedEmail, createSession, type Account, type AuthBackend, type Role } from './session'

function account(email: string, role: Role = 'pending', blocked = false): Account {
  return { userId: `id-${email}`, email, role, blocked, createdAt: '2026-12-08T09:00:00Z' }
}

/** Signing in kept in memory. */
function fakeBackend(accounts: Account[] = [], signedIn: string | null = null) {
  const state = {
    accounts,
    signedIn,
    passwords: new Map(accounts.map((a) => [a.email, 'the right password'])),
    listener: () => undefined,
    failAccount: false,
    confirmByMail: false,
    signUpError: null as unknown,
  }
  const backend: AuthBackend = {
    user: async () => (state.signedIn ? { id: `id-${state.signedIn}`, email: state.signedIn } : null),
    onChange: (listener) => void (state.listener = listener as () => undefined),
    async signIn(email, password) {
      if (state.passwords.get(email) !== password) throw { status: 400, code: 'invalid_credentials' }
      state.signedIn = email
    },
    async signUp(email, password) {
      if (state.signUpError) throw state.signUpError
      if (state.passwords.has(email)) throw { status: 422, code: 'user_already_exists' }
      state.passwords.set(email, password)
      state.accounts.push(account(email))
      if (state.confirmByMail) return false
      state.signedIn = email
      return true
    },
    signOut: async () => void (state.signedIn = null),
    async account(userId) {
      if (state.failAccount) throw new Error('no network')
      const found = state.accounts.find((a) => a.userId === userId)
      return found ? { ...found } : null
    },
    accounts: async () => state.accounts.map((a) => ({ ...a })),
    async change(userId, patch) {
      const found = state.accounts.find((a) => a.userId === userId)
      if (!found) return false
      Object.assign(found, patch)
      return true
    },
    async remove(userId) {
      const before = state.accounts.length
      state.accounts = state.accounts.filter((a) => a.userId !== userId)
      return state.accounts.length < before
    },
  }
  return { state, backend }
}

describe('allowedEmail', () => {
  it('takes addresses at the company only', () => {
    expect(allowedEmail('an@baloise.be')).toBe(true)
    expect(allowedEmail('  An.Peeters@Baloise.BE ')).toBe(true)
    expect(allowedEmail('an@baloise.com')).toBe(false)
    expect(allowedEmail('an@baloise.be.evil.com')).toBe(false)
    expect(allowedEmail('an@evil.com@baloise.be')).toBe(false)
    expect(allowedEmail('an@xbaloise.be')).toBe(false)
    expect(allowedEmail('@baloise.be')).toBe(false)
  })
})

describe('session', () => {
  it('starts signed out when nobody signed in', async () => {
    const session = createSession(fakeBackend().backend)
    expect(session.getState()).toEqual({ status: 'loading' })
    await session.start()
    expect(session.getState()).toEqual({ status: 'signedOut', notice: null })
  })

  it('makes no account for an address from elsewhere, or with a short password', async () => {
    const { state, backend } = fakeBackend()
    const session = createSession(backend)
    await session.start()

    await expect(session.signUp('an@gmail.com', 'a long password')).rejects.toThrow(/Only addresses at baloise.be/)
    await expect(session.signUp('an@baloise.be', 'short')).rejects.toThrow(/at least 10/)
    expect(state.accounts).toEqual([])
  })

  it('makes an account that waits: signed in, but nothing opens', async () => {
    const { backend } = fakeBackend()
    const session = createSession(backend)
    await session.start()

    await session.signUp(' An@Baloise.be ', 'a long password')

    expect(session.getState()).toMatchObject({ status: 'signedIn', account: { email: 'an@baloise.be', role: 'pending' } })
    expect(session.canOpen()).toBe(false)
    expect(session.canEdit()).toBe(false)
    expect(session.isAdmin()).toBe(false)
  })

  it('says why no account was made', async () => {
    const { state, backend } = fakeBackend([account('an@baloise.be')])
    const session = createSession(backend)
    await session.start()

    await expect(session.signUp('an@baloise.be', 'a long password')).rejects.toThrow(/already/)
    state.signUpError = { status: 500, message: 'Database error saving new user' }
    await expect(session.signUp('zoe@baloise.be', 'a long password')).rejects.toThrow(/Only addresses at baloise.be/)
    state.signUpError = null
    state.confirmByMail = true
    await expect(session.signUp('zoe@baloise.be', 'a long password')).rejects.toThrow(/Confirm email/)
    expect(session.getState().status).toBe('signedOut')
  })

  it('signs in with the right password only', async () => {
    const session = createSession(fakeBackend([account('an@baloise.be', 'viewer')]).backend)
    await session.start()

    await expect(session.signIn('an@baloise.be', 'a guess')).rejects.toThrow(/not right/)
    expect(session.getState().status).toBe('signedOut')

    await session.signIn('AN@baloise.be', 'the right password')
    expect(session.getState()).toMatchObject({ status: 'signedIn', account: { role: 'viewer' } })
    expect(session.canOpen()).toBe(true)
    expect(session.canEdit()).toBe(false)
  })

  it('follows a sign-in from another window', async () => {
    const { state, backend } = fakeBackend([account('an@baloise.be', 'editor')])
    const session = createSession(backend)
    await session.start()

    state.signedIn = 'an@baloise.be'
    state.listener()
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(session.getState().status).toBe('signedIn')
    expect(session.canEdit()).toBe(true)
  })

  it('lets a blocked account do nothing', async () => {
    const session = createSession(fakeBackend([account('an@baloise.be', 'admin', true)], 'an@baloise.be').backend)
    await session.start()

    expect(session.getState()).toMatchObject({ status: 'signedIn', account: { blocked: true } })
    expect(session.canOpen()).toBe(false)
    expect(session.canEdit()).toBe(false)
    expect(session.isAdmin()).toBe(false)
    await expect(session.accounts()).rejects.toBeInstanceOf(SessionRefused)
  })

  it('signs out an account that is gone', async () => {
    const { state, backend } = fakeBackend([], 'an@baloise.be')
    const session = createSession(backend)
    await session.start()

    expect(session.getState()).toMatchObject({ status: 'signedOut', notice: expect.stringContaining('not there') })
    expect(state.signedIn).toBeNull()
  })

  it('is unreachable when the account cannot be read, and can be started again', async () => {
    const { state, backend } = fakeBackend([account('an@baloise.be')], 'an@baloise.be')
    state.failAccount = true
    const session = createSession(backend)
    await session.start()
    expect(session.getState()).toEqual({ status: 'unreachable' })

    state.failAccount = false
    await session.start()
    expect(session.getState().status).toBe('signedIn')
  })

  it('picks up a role the administrator changed, and keeps the account when a look fails', async () => {
    const { state, backend } = fakeBackend([account('an@baloise.be')], 'an@baloise.be')
    const session = createSession(backend)
    await session.start()
    let told = 0
    session.subscribe(() => (told += 1))

    await session.refresh()
    expect(told).toBe(0)

    state.accounts[0]!.role = 'editor'
    await session.refresh()
    expect(told).toBe(1)
    expect(session.canOpen()).toBe(true)
    expect(session.canEdit()).toBe(true)

    state.failAccount = true
    await session.refresh()
    expect(session.getState().status).toBe('signedIn')
  })

  it('lets the administrator change other accounts, never their own', async () => {
    const { state, backend } = fakeBackend(
      [account('zoe@baloise.be'), account('daniel@baloise.be', 'admin')],
      'daniel@baloise.be',
    )
    const session = createSession(backend)
    await session.start()

    expect((await session.accounts()).map((a) => a.email)).toEqual(['daniel@baloise.be', 'zoe@baloise.be'])
    await session.setRole('id-zoe@baloise.be', 'editor')
    await session.setBlocked('id-zoe@baloise.be', true)
    expect(state.accounts[0]).toMatchObject({ role: 'editor', blocked: true })

    await expect(session.setRole('id-daniel@baloise.be', 'viewer')).rejects.toThrow(/your own account/)
    await expect(session.remove('id-daniel@baloise.be')).rejects.toThrow(/your own account/)
    await expect(session.setBlocked('id-nobody', true)).rejects.toBeInstanceOf(SessionRefused)

    await session.remove('id-zoe@baloise.be')
    expect(state.accounts.map((a) => a.email)).toEqual(['daniel@baloise.be'])
    await expect(session.remove('id-zoe@baloise.be')).rejects.toBeInstanceOf(SessionRefused)
  })

  it('lets nobody else change accounts', async () => {
    const { state, backend } = fakeBackend([account('an@baloise.be', 'editor'), account('zoe@baloise.be')], 'an@baloise.be')
    const session = createSession(backend)
    await session.start()

    await expect(session.setRole('id-zoe@baloise.be', 'admin')).rejects.toBeInstanceOf(SessionRefused)
    await expect(session.remove('id-zoe@baloise.be')).rejects.toBeInstanceOf(SessionRefused)
    await expect(session.accounts()).rejects.toBeInstanceOf(SessionRefused)
    expect(state.accounts[1]!.role).toBe('pending')
  })
})
