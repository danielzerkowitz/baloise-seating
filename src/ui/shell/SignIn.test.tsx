// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { SessionRefused, type Session } from '../../state/session'
import { SignIn, Waiting } from './SignIn'

/** Only what the pages use; every call is recorded. */
function fakeSession(refuse: string | null = null) {
  const calls: string[] = []
  const answer = (call: string) => async () => {
    if (refuse) throw new SessionRefused(refuse)
    calls.push(call)
  }
  const session = {
    signIn: (email: string, password: string) => answer(`in ${email} ${password}`)(),
    signUp: (email: string, password: string) => answer(`new ${email} ${password}`)(),
    refresh: answer('refresh'),
    signOut: answer('out'),
  } as unknown as Session
  return { calls, session }
}

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

afterEach(cleanup)

describe('SignIn', () => {
  it('signs in with address and password', async () => {
    const { calls, session } = fakeSession()
    render(<SignIn session={session} />)
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Sign in' }).disabled).toBe(true)

    type('Email address', 'an@baloise.be')
    type('Password', 'my password')
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    await waitFor(() => expect(calls).toEqual(['in an@baloise.be my password']))
  })

  it('says why signing in did not work', async () => {
    const { session } = fakeSession('The address or the password is not right.')
    render(<SignIn session={session} />)

    type('Email address', 'an@baloise.be')
    type('Password', 'a guess')
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    expect((await screen.findByRole('alert')).textContent).toBe('The address or the password is not right.')
  })

  it('makes an account once the password is long enough and typed twice the same', async () => {
    const { calls, session } = fakeSession()
    render(<SignIn session={session} />)
    fireEvent.click(screen.getByRole('button', { name: 'Make an account' }))
    const make = screen.getByRole<HTMLButtonElement>('button', { name: 'Make the account' })

    type('Email address', 'an@baloise.be')
    type('Password', 'short')
    type('Password, once more', 'short')
    expect(make.disabled).toBe(true)

    type('Password', 'a long password')
    type('Password, once more', 'a long passwork')
    expect(make.disabled).toBe(true)
    expect(screen.getByRole('alert').textContent).toBe('The two passwords are not the same.')

    type('Password, once more', 'a long password')
    expect(make.disabled).toBe(false)
    fireEvent.click(make)

    await waitFor(() => expect(calls).toEqual(['new an@baloise.be a long password']))
  })
})

describe('Waiting', () => {
  it('looks again whether the administrator let the account in, and signs out', async () => {
    const { calls, session } = fakeSession()
    render(<Waiting session={session} email="an@baloise.be" />)
    expect(screen.getByText(/an@baloise.be is made/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
    expect((await screen.findByRole('status')).textContent).toBe('Not yet.')

    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    await waitFor(() => expect(calls).toEqual(['refresh', 'out']))
  })
})
