import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { teamStyle } from '../../domain/color'
import { seatsNeeded } from '../../domain/model'
import { WEEKDAYS, WEEKDAY_NAME, type Project, type Team, type Weekday } from '../../domain/types'
import { dispatch } from '../../state/store'
import { MAX_TEAM_SIZE } from './limits'
import { PopoverMenu, type PopoverMenuItem } from './Popover'
import { moveTeamDay, seatOnPlan, teamLabel } from './teamActions'

/* One team on one weekday: the number of people to plan on that day. A number plans the
   day; an empty cell (or 0) leaves it off the plan. */

/** The digits typed, as a number; null while there is nothing to read. */
function parse(text: string): number | null {
  return /^\d+$/.test(text) ? Number(text) : null
}

export function DayCell(props: { project: Project; team: Team; day: Weekday }) {
  const { project, team, day } = props
  const [menuOpen, setMenuOpen] = useState(false)
  const cellRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const planned = team.days.includes(day)
  const people = planned ? seatsNeeded(team, project.settings, day) : 0
  const stored = planned ? String(people) : ''
  // While someone types the text is a draft: an emptied cell on the way to another number
  // must not take the day off the plan (and its seats with it) before the typing is done.
  const [draft, setDraft] = useState<string | null>(null)

  // An undo, or a change made elsewhere, shows through unless it is what is being typed.
  useEffect(() => {
    setDraft((current) => (current !== null && (parse(current) ?? 0) !== people ? null : current))
  }, [people])

  const name = teamLabel(team)
  const label = `People of ${name} to plan on ${WEEKDAY_NAME[day]}`

  const setPeople = (n: number) =>
    dispatch(
      { type: 'team/setDayPeople', id: team.id, day, people: Math.min(MAX_TEAM_SIZE, n) },
      { coalesce: `team-day-${team.id}-${day}` },
    )

  /** Ends the edit: an empty cell or 0 takes the day off the plan. */
  const settle = () => {
    if (draft === null) return
    const n = parse(draft) ?? 0
    if (n === 0 || n > MAX_TEAM_SIZE) setPeople(n)
    setDraft(null)
  }

  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      if (!planned) return
      event.preventDefault()
      setMenuOpen(true)
    } else if (event.key === 'Enter') {
      settle()
    } else if (event.key === 'Escape' && draft !== null) {
      setDraft(null)
    }
  }

  const items: PopoverMenuItem[] = []
  if (planned) {
    for (const to of WEEKDAYS) {
      if (team.days.includes(to)) continue
      items.push({
        key: `move-${to}`,
        label: `Move this team day to ${WEEKDAY_NAME[to]}`,
        onSelect: () => moveTeamDay(team, day, to),
      })
    }
    items.push({
      key: 'show',
      label: 'Show on the plan',
      separated: items.length > 0,
      onSelect: () => seatOnPlan(project, team, day),
    })
  }

  return (
    <td
      className="teams-td"
      onContextMenu={(event) => {
        if (!planned) return
        event.preventDefault()
        setMenuOpen(true)
      }}
    >
      <div
        ref={cellRef}
        className={planned ? 'teams-day teams-day--planned' : 'teams-day'}
        style={teamStyle(team.color) as CSSProperties}
      >
        <input
          ref={inputRef}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          className={`teams-slot teams-day__input sign${planned ? ' teams-slot--planned' : ''}`}
          aria-label={label}
          title={planned ? `${label}. Right-click for more.` : label}
          data-day-cell={day}
          value={draft ?? stored}
          onChange={(event) => {
            const text = event.target.value.replace(/\D/g, '').slice(0, 4)
            setDraft(text)
            const n = parse(text)
            if (n !== null && n > 0 && n <= MAX_TEAM_SIZE) setPeople(n)
          }}
          onFocus={(event) => event.currentTarget.select()}
          onBlur={settle}
          onKeyDown={onKeyDown}
        />
      </div>
      {menuOpen && items.length > 0 ? (
        <PopoverMenu
          anchorRef={cellRef}
          label={`${name} on ${WEEKDAY_NAME[day]}`}
          items={items}
          onClose={(refocus) => {
            setMenuOpen(false)
            if (refocus) inputRef.current?.focus()
          }}
        />
      ) : null}
    </td>
  )
}
