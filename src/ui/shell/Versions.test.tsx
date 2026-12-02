// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { UnsavedChanges, VersionRefused, VersionsNotSetUp, type PlanSummary, type Versions } from '../../state/store'
import { clearToasts, ToastRegion } from '../primitives'
import { SaveAsDialog, VersionsDialog } from './Versions'

function plan(id: string, over: Partial<PlanSummary> = {}): PlanSummary {
  return { id, name: id, updatedAt: '2026-11-27T15:56:00Z', current: false, deleted: false, ...over }
}

/** Versions kept in memory; every call is recorded. */
function fakeVersions(plans: PlanSummary[], openId: string) {
  const state = { plans, calls: [] as string[] }
  const versions: Versions = {
    opened: async () => ({ id: openId, current: state.plans.some((p) => p.id === openId && p.current), askedMissing: false }),
    list: async () => state.plans.map((p) => ({ ...p })),
    openVersion: async (id) => void state.calls.push(`open ${id}`),
    saveAs: async (name) => void state.calls.push(`save as ${name}`),
    remove: async (id) => {
      state.calls.push(`remove ${id}`)
      state.plans = state.plans.map((p) => (p.id === id ? { ...p, deleted: true } : p))
    },
    restore: async (id) => {
      state.calls.push(`restore ${id}`)
      state.plans = state.plans.map((p) => (p.id === id ? { ...p, deleted: false } : p))
    },
    makeCurrent: async (id) => {
      state.calls.push(`current ${id}`)
      state.plans = state.plans.map((p) => ({ ...p, current: p.id === id }))
    },
  }
  return { state, versions }
}

function showList(versions: Versions) {
  render(
    <>
      <VersionsDialog versions={versions} open onClose={() => undefined} onSaveAs={() => undefined} />
      <ToastRegion />
    </>,
  )
}

const rowOf = (name: string) => screen.getByText(name).closest('li') as HTMLElement

afterEach(() => {
  cleanup()
  clearToasts()
})

describe('VersionsDialog', () => {
  it('lists the versions and marks the current one and the open one', async () => {
    const { versions } = fakeVersions([plan('2026 Q4', { current: true }), plan('2027 Q1')], '2027 Q1')
    showList(versions)
    const current = await waitFor(() => rowOf('2026 Q4'))
    expect(within(current).getByText('Current')).toBeTruthy()
    expect(within(current).queryByRole('button', { name: /Make .* current/ })).toBeNull()
    expect(within(current).getByRole('button', { name: 'Delete 2026 Q4' })).toHaveProperty('disabled', true)

    const open = rowOf('2027 Q1')
    expect(within(open).getByText('Open here')).toBeTruthy()
    expect(within(open).queryByRole('button', { name: 'Open 2027 Q1' })).toBeNull()
    expect(within(open).getByRole('button', { name: 'Delete 2027 Q1' })).toHaveProperty('disabled', true)
  })

  it('opens another version', async () => {
    const { versions, state } = fakeVersions([plan('main', { current: true }), plan('q1')], 'main')
    showList(versions)
    fireEvent.click(await screen.findByRole('button', { name: 'Open q1' }))
    await waitFor(() => expect(state.calls).toEqual(['open q1']))
  })

  it('makes a version current and shows it', async () => {
    const { versions, state } = fakeVersions([plan('main', { current: true }), plan('q1')], 'main')
    showList(versions)
    fireEvent.click(await screen.findByRole('button', { name: 'Make q1 the current version' }))
    await waitFor(() => expect(within(rowOf('q1')).getByText('Current')).toBeTruthy())
    expect(state.calls).toEqual(['current q1'])
    expect(screen.getByText('q1 is now the current version')).toBeTruthy()
  })

  it('deletes a version, keeps it under the deleted ones and restores it', async () => {
    const { versions, state } = fakeVersions([plan('main', { current: true }), plan('q1'), plan('q2')], 'main')
    showList(versions)
    fireEvent.click(await screen.findByRole('button', { name: 'Delete q2' }))
    const deleted = await screen.findByRole('list', { name: 'Deleted versions' })
    expect(within(deleted).getByText('q2')).toBeTruthy()
    expect(within(screen.getByRole('list', { name: 'Versions' })).queryByText('q2')).toBeNull()

    fireEvent.click(within(deleted).getByRole('button', { name: 'Restore q2' }))
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Deleted versions' })).toBeNull())
    expect(within(screen.getByRole('list', { name: 'Versions' })).getByText('q2')).toBeTruthy()
    expect(state.calls).toEqual(['remove q2', 'restore q2'])
  })

  it('says why a change was refused and changes nothing', async () => {
    const { versions } = fakeVersions([plan('main', { current: true }), plan('q1')], 'main')
    versions.remove = async () => {
      throw new VersionRefused('The current version cannot be deleted. Make another version current first.')
    }
    showList(versions)
    fireEvent.click(await screen.findByRole('button', { name: 'Delete q1' }))
    expect(await screen.findByText(/cannot be deleted/)).toBeTruthy()
    expect(within(screen.getByRole('list', { name: 'Versions' })).getByText('q1')).toBeTruthy()
  })

  it('says what to do when the database was not updated yet', async () => {
    const { versions } = fakeVersions([], 'main')
    versions.list = async () => {
      throw new VersionsNotSetUp()
    }
    showList(versions)
    expect((await screen.findByRole('alert')).textContent).toContain('20261202000000_plan_versions.sql')
  })
})

describe('SaveAsDialog', () => {
  function showSaveAs(versions: Versions) {
    render(<SaveAsDialog versions={versions} open onClose={() => undefined} planName="Office plan" />)
    return screen.getByLabelText('Name of the new version') as HTMLInputElement
  }

  it('starts from the name of the plan and saves under the name typed', async () => {
    const { versions, state } = fakeVersions([plan('main', { current: true })], 'main')
    const input = showSaveAs(versions)
    expect(input.value).toBe('Office plan')
    fireEvent.change(input, { target: { value: '2027 Q1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save and open' }))
    await waitFor(() => expect(state.calls).toEqual(['save as 2027 Q1']))
  })

  it('does not save without a name', () => {
    const { versions, state } = fakeVersions([plan('main', { current: true })], 'main')
    const input = showSaveAs(versions)
    fireEvent.change(input, { target: { value: '   ' } })
    expect(screen.getByRole('button', { name: 'Save and open' })).toHaveProperty('disabled', true)
    fireEvent.submit(input.closest('form') as HTMLFormElement)
    expect(state.calls).toEqual([])
  })

  it('stays open and says why when the plan could not be saved', async () => {
    const { versions } = fakeVersions([plan('main', { current: true })], 'main')
    versions.saveAs = vi.fn(async () => {
      throw new UnsavedChanges()
    })
    showSaveAs(versions)
    fireEvent.click(screen.getByRole('button', { name: 'Save and open' }))
    expect((await screen.findByRole('alert')).textContent).toContain('could not be saved')
    expect(screen.getByRole('button', { name: 'Save and open' })).toHaveProperty('disabled', false)
  })
})
