import { useRef } from 'react'
import type { Issue } from '../../domain/conflicts'
import { dayLoad, type DayLoad } from '../../domain/model'
import { WEEKDAYS, WEEKDAY_NAME, WEEKDAY_SHORT, type Id, type Project, type Weekday } from '../../domain/types'
import { setUi } from '../../state/ui'
import { plural } from '../format'
import { IconError } from '../icons'
import { Meter } from '../primitives'

/* The plan counts what is placed: the seats assigned on a day against the seats the
   building has. Whether every team could come in at full strength is a question for Teams
   and days; a day planned with fewer people on purpose is not a warning here. */

/** Desks and overflow seats together: everything a team can be given. */
function seatsAvailable(load: DayLoad): number {
  return load.capacity.desks + load.capacity.overflow
}

/** How the seats assigned on a day compare with the building, in a few words. */
function dayStatusText(load: DayLoad): string {
  const free = seatsAvailable(load) - load.assigned
  return free >= 0 ? `${free} free` : `${-free} over`
}

function DayStatus({ load }: { load: DayLoad }) {
  const text = dayStatusText(load)
  if (load.assigned > seatsAvailable(load)) {
    return (
      <span className="plan-day__status plan-day__status--over">
        <IconError className="plan-icon" />
        {text}
      </span>
    )
  }
  return <span className="plan-day__status muted">{text}</span>
}

/** What a day's badges count: its conflicts, and the teams that still need seats. */
function dayCounts(issues: readonly Issue[], day: Weekday): { conflicts: number; teamsToSeat: number } {
  let conflicts = 0
  const teams = new Set<Id>()
  for (const issue of issues) {
    if (issue.day !== day) continue
    if (issue.severity === 'error') conflicts += 1
    else if (issue.severity === 'todo') for (const id of issue.teamIds) teams.add(id)
  }
  return { conflicts, teamsToSeat: teams.size }
}

/** The week as five buttons: pick the day to plan and see at a glance how full each is. */
export function DayStrip(props: { project: Project; issues: readonly Issue[]; day: Weekday }) {
  const { project, issues } = props
  const buttons = useRef(new Map<Weekday, HTMLButtonElement>())

  /** Arrow keys: show the day next door and take the focus along, so the arrows keep working. */
  const showNeighbour = (day: Weekday | undefined) => {
    if (!day) return
    setUi({ day })
    buttons.current.get(day)?.focus()
  }

  return (
    <div className="plan-days" role="group" aria-label="Day">
      {WEEKDAYS.map((day, index) => {
        const load = dayLoad(project, day)
        const { conflicts, teamsToSeat } = dayCounts(issues, day)
        const available = seatsAvailable(load)
        const label = [
          `${WEEKDAY_NAME[day]}: ${load.assigned} of ${plural(available, 'seat')} assigned`,
          dayStatusText(load),
          conflicts > 0 ? plural(conflicts, 'conflict') : null,
          teamsToSeat > 0 ? `${plural(teamsToSeat, 'team')} to seat` : null,
        ]
          .filter(Boolean)
          .join(', ')
        return (
          <button
            key={day}
            ref={(el) => {
              if (el) buttons.current.set(day, el)
              else buttons.current.delete(day)
            }}
            type="button"
            className="plan-day"
            aria-pressed={day === props.day}
            aria-label={label}
            onClick={() => setUi({ day })}
            onKeyDown={(e) => {
              if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
              e.preventDefault()
              showNeighbour(WEEKDAYS[e.key === 'ArrowLeft' ? index - 1 : index + 1])
            }}
          >
            {/* Both names are rendered; plan.css shows the short one in narrow windows. */}
            <span className="plan-day__name plan-day__name--full">{WEEKDAY_NAME[day]}</span>
            <span className="plan-day__name plan-day__name--short">{WEEKDAY_SHORT[day]}</span>
            <span className="plan-day__load">
              <span className="plan-day__needed sign">{load.assigned}</span>
              <span className="plan-day__of muted">of {plural(available, 'seat')}</span>
            </span>
            <span className="plan-day__meter">
              <Meter value={load.assigned} max={available} />
            </span>
            <DayStatus load={load} />
            {/* Always there, also empty: its line is kept free so the plan below does not jump
                when the first badge of the week appears or the last one goes. */}
            <span className="plan-day__badges">
              {conflicts > 0 ? <span className="badge badge--error">{plural(conflicts, 'conflict')}</span> : null}
              {teamsToSeat > 0 ? <span className="badge badge--quiet">{teamsToSeat} to seat</span> : null}
            </span>
          </button>
        )
      })}
    </div>
  )
}
