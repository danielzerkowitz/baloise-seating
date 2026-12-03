import { useRef } from 'react'
import type { Issue } from '../../domain/conflicts'
import { floorLoad } from '../../domain/model'
import { WEEKDAYS, WEEKDAY_NAME, WEEKDAY_SHORT, type Floor, type Id, type Project, type Weekday } from '../../domain/types'
import { setUi } from '../../state/ui'
import { plural } from '../format'
import { IconError } from '../icons'
import { Meter } from '../primitives'

/* The plan counts what is placed on the floor it shows: the desks assigned there on a day
   against the desks that floor has, as the floor stack does. Overflow seats are left out on
   both sides. Whether every team could come in at full strength is a question for Teams and
   days; a day planned with fewer people on purpose is not a warning here. */

/** The desks of the shown floor on one day. */
interface DeskCount {
  assigned: number
  available: number
}

function deskCount(project: Project, floor: Floor | undefined, day: Weekday): DeskCount {
  if (!floor) return { assigned: 0, available: 0 }
  const load = floorLoad(project, floor, day)
  return { assigned: load.usedDesks, available: load.capacity.desks }
}

/** How the desks assigned on a day compare with the floor, in a few words. */
function dayStatusText(count: DeskCount): string {
  const free = count.available - count.assigned
  return free >= 0 ? `${free} free` : `${-free} over`
}

function DayStatus({ count }: { count: DeskCount }) {
  const text = dayStatusText(count)
  if (count.assigned > count.available) {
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

/** The week as five buttons: pick the day to plan and see at a glance how full the shown
 *  floor is on each. */
export function DayStrip(props: {
  project: Project
  issues: readonly Issue[]
  day: Weekday
  /** The floor the plan shows, if the project has one. */
  floor: Floor | undefined
}) {
  const { project, issues, floor } = props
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
        const count = deskCount(project, floor, day)
        const { conflicts, teamsToSeat } = dayCounts(issues, day)
        const label = [
          `${WEEKDAY_NAME[day]}: ${count.assigned} of ${plural(count.available, 'desk')} assigned`,
          dayStatusText(count),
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
              <span className="plan-day__needed sign">{count.assigned}</span>
              <span className="plan-day__of muted">of {plural(count.available, 'desk')}</span>
            </span>
            <span className="plan-day__meter">
              <Meter value={count.assigned} max={count.available} />
            </span>
            <DayStatus count={count} />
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
