import type { KeyboardEvent as ReactKeyboardEvent, ReactNode, RefObject } from 'react'
import { WEEKDAYS, WEEKDAY_NAME, WEEKDAY_SHORT, type Id, type Project, type Team } from '../../domain/types'
import { setUi, useUi } from '../../state/ui'
import { plural } from '../format'
import { IconChevronDown } from '../icons'
import { Segmented } from '../primitives'
import { DayLoadHeader } from './DayLoadHeader'
import { collapsedFor, groupByOrg, groupTotals, levelOf, type OrgLevel } from './orgGroups'
import { QuickAddRow } from './QuickAddRow'
import { TeamRow } from './TeamRow'

/** Arrow keys walk the grid of day cells: left and right along a team's week, up and down
 *  along a weekday. In a day's field left and right first move through what is typed and
 *  only leave the field at its edge. The day buttons of the row for adding a team are part
 *  of the grid. */
function moveBetweenDayCells(event: ReactKeyboardEvent<HTMLTableSectionElement>): void {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  const from = event.target
  // Keys pressed in a cell's menu also arrive here; only a day cell itself counts.
  if (!(from instanceof HTMLElement) || !from.matches('[data-day-cell]')) return
  const row = from.closest('tr')
  const at = WEEKDAYS.findIndex((day) => day === from.dataset.dayCell)
  if (!row || at < 0) return

  let to: HTMLElement | null = null
  if (from instanceof HTMLInputElement && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
    const { selectionStart, selectionEnd, value } = from
    const atEdge =
      selectionStart === selectionEnd && (event.key === 'ArrowLeft' ? selectionStart === 0 : selectionEnd === value.length)
    // With the whole number selected (as on arriving in the field) the key also moves on.
    const allSelected = selectionStart === 0 && selectionEnd === value.length
    if (!atEdge && !allSelected) return
  }
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    const day = WEEKDAYS[event.key === 'ArrowLeft' ? at - 1 : at + 1]
    to = day ? row.querySelector<HTMLElement>(`[data-day-cell="${day}"]`) : null
  } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    // The headings of the grouped table are rows without day cells: they are stepped over.
    const step = (from: Element) => (event.key === 'ArrowUp' ? from.previousElementSibling : from.nextElementSibling)
    for (let next = step(row); next && !to; next = step(next)) {
      to = next.querySelector<HTMLElement>(`[data-day-cell="${WEEKDAYS[at]}"]`)
    }
  } else {
    return
  }
  // Also at the edge of the grid, where there is nowhere to go: the page must not scroll
  // under a key that is used for moving between cells.
  event.preventDefault()
  to?.focus()
}

/** A heading of the grouped table: a domain or an ART. A click opens or closes what is
 *  under it; its cells sum up its teams, so a closed heading still says what it holds. */
function GroupRow(props: {
  project: Project
  level: 'domain' | 'art'
  /** An ART under a domain's heading is set in; one that stands at the top is not. */
  nested: boolean
  groupKey: string
  name: string
  /** "2 ARTs, 7 teams" */
  holds: string
  teams: readonly Team[]
  collapsed: boolean
  trailingColumns: number
  onToggle: (key: string) => void
}) {
  const totals = groupTotals(props.project, props.teams)
  const className = [
    'teams-group',
    `teams-group--${props.level}`,
    props.nested ? 'teams-group--nested' : '',
    props.collapsed ? 'teams-group--closed' : '',
  ]
    .filter(Boolean)
    .join(' ')
  return (
    <tr className={className}>
      <th scope="row" colSpan={3} className="teams-group__head">
        <button
          type="button"
          className="teams-group__toggle"
          aria-expanded={!props.collapsed}
          data-row-focus=""
          onClick={() => props.onToggle(props.groupKey)}
        >
          <IconChevronDown className="teams-group__chevron" />
          <span className="teams-group__name truncate">{props.name}</span>
          <span className="teams-group__holds">{props.holds}</span>
        </button>
      </th>
      <td className="teams-group__cell num">
        {totals.teams > 0 ? <span className="sign teams-group__n">{totals.people}</span> : null}
      </td>
      {WEEKDAYS.map((day) => (
        <td key={day} className="teams-group__cell teams-group__cell--day">
          {totals.perDay[day] > 0 ? <span className="sign teams-group__n">{totals.perDay[day]}</span> : null}
        </td>
      ))}
      <td className="teams-group__cell" colSpan={props.trailingColumns} />
    </tr>
  )
}

const GROUPING_OPTIONS = [
  { value: 'org', label: 'By domain and ART' },
  { value: 'none', label: 'Flat list' },
] as const

/** The matrix: one row per team, one column per weekday, the load of each day on top and a
 *  row for adding a team at the bottom. With domains or ARTs in the plan the teams stand
 *  under headings for them, which open and close. */
export function TeamsTable(props: {
  project: Project
  /** The name field of the row for adding a team. */
  quickAddNameRef: RefObject<HTMLInputElement | null>
  onOpenNotes: (teamId: Id) => void
  onChangeOrg: (teamId: Id) => void
  /** Called right before the only team that is left is removed from its row. */
  onRemoveLast: () => void
  onEditOrg: () => void
}) {
  const { project } = props
  const { focusTeamId, teamsGrouping, collapsedGroups } = useUi()

  // A preferred floor is only a question when there is more than one floor.
  const withFloor = project.floors.length > 1
  const trailingColumns = withFloor ? 2 : 1

  // Without a domain or an ART there is nothing to group by.
  const hasOrg = project.domains.length > 0 || project.arts.length > 0
  const grouped = hasOrg && teamsGrouping === 'org'
  const groups = grouped ? groupByOrg(project) : []
  // Without domains there is one group, of everything in no domain: its heading would say
  // nothing, and the ARTs stand at the top.
  const withDomains = project.domains.length > 0
  const collapsed = new Set(collapsedGroups)

  const toggle = (key: string) =>
    setUi({ collapsedGroups: collapsed.has(key) ? collapsedGroups.filter((k) => k !== key) : [...collapsedGroups, key] })

  // Colour, team, code, people, and domain and ART when the list is flat.
  const leadingColumns = grouped ? 4 : 6

  const teamRow = (team: Team) => (
    <TeamRow
      key={team.id}
      project={project}
      team={team}
      onEditOrg={props.onEditOrg}
      withOrg={!grouped}
      onChangeOrg={props.onChangeOrg}
      focusName={team.id === focusTeamId}
      withFloor={withFloor}
      onOpenNotes={props.onOpenNotes}
      onRemoveLast={props.onRemoveLast}
    />
  )

  const rows: ReactNode[] = []
  if (!grouped) rows.push(...project.teams.map(teamRow))
  for (const group of groups) {
    const closed = withDomains && collapsed.has(group.key)
    if (withDomains) {
      const arts = group.arts.filter((each) => each.art !== null).length
      const holds = [arts > 0 ? plural(arts, 'ART') : '', group.all.length > 0 ? plural(group.all.length, 'team') : 'no teams']
      rows.push(
        <GroupRow
          key={group.key}
          project={project}
          level="domain"
          nested={false}
          groupKey={group.key}
          name={group.name}
          holds={holds.filter(Boolean).join(', ')}
          teams={group.all}
          collapsed={closed}
          trailingColumns={trailingColumns}
          onToggle={toggle}
        />,
      )
    }
    if (closed) continue
    rows.push(...group.teams.map(teamRow))
    for (const art of group.arts) {
      const artClosed = collapsed.has(art.key)
      rows.push(
        <GroupRow
          key={art.key}
          project={project}
          level="art"
          nested={withDomains}
          groupKey={art.key}
          name={art.name}
          holds={art.teams.length > 0 ? plural(art.teams.length, 'team') : 'no teams'}
          teams={art.teams}
          collapsed={artClosed}
          trailingColumns={trailingColumns}
          onToggle={toggle}
        />,
      )
      if (!artClosed) rows.push(...art.teams.map(teamRow))
    }
  }

  const levelOptions: { value: OrgLevel; label: string }[] = [
    ...(withDomains ? [{ value: 'domains' as const, label: 'Domains' }] : []),
    ...(groups.some((group) => group.arts.length > 0) ? [{ value: 'arts' as const, label: 'ARTs' }] : []),
    { value: 'teams', label: 'Teams' },
  ]
  const tableClass = ['table', 'teams-table', withFloor ? 'teams-table--floors' : '', grouped ? 'teams-table--grouped' : '']
    .filter(Boolean)
    .join(' ')

  return (
    <>
      {hasOrg ? (
        <div className="teams-toolbar">
          <div className="teams-toolbar__item">
            <span className="teams-toolbar__label" aria-hidden="true">
              Group
            </span>
            <Segmented
              small
              label="Group the teams"
              options={GROUPING_OPTIONS}
              value={teamsGrouping}
              onChange={(value) => setUi({ teamsGrouping: value })}
            />
          </div>
          {grouped ? (
            <div className="teams-toolbar__item">
              <span className="teams-toolbar__label" aria-hidden="true">
                Show
              </span>
              <Segmented<OrgLevel | 'mixed'>
                small
                label="Open the table down to"
                options={levelOptions}
                value={levelOf(groups, collapsedGroups) ?? 'mixed'}
                onChange={(level) => {
                  if (level !== 'mixed') setUi({ collapsedGroups: collapsedFor(groups, level) })
                }}
              />
            </div>
          ) : null}
        </div>
      ) : null}
      <div className="teams-scroll">
        <table className={tableClass} aria-label="Teams and their team days">
          <colgroup>
            <col className="teams-col--color" />
            <col />
            <col className="teams-col--code" />
            {grouped ? null : (
              <>
                <col className="teams-col--domain" />
                <col className="teams-col--art" />
              </>
            )}
            <col className="teams-col--people" />
            {WEEKDAYS.map((day) => (
              <col key={day} className="teams-col--day" />
            ))}
            {withFloor ? <col className="teams-col--floor" /> : null}
            <col className="teams-col--menu" />
          </colgroup>
          <thead>
            <tr>
              <th scope="col" className="teams-th">
                <span className="visually-hidden">Colour</span>
              </th>
              <th scope="col" className="teams-th">
                Team
              </th>
              <th scope="col" className="teams-th">
                Code
              </th>
              {grouped ? null : (
                <>
                  <th scope="col" className="teams-th">
                    Domain
                  </th>
                  <th scope="col" className="teams-th">
                    ART
                  </th>
                </>
              )}
              <th scope="col" className="teams-th num">
                People
              </th>
              {WEEKDAYS.map((day) => (
                <th key={day} scope="col" className="teams-th teams-th--day">
                  <span aria-hidden="true">{WEEKDAY_SHORT[day]}</span>
                  <span className="visually-hidden">{WEEKDAY_NAME[day]}</span>
                </th>
              ))}
              {withFloor ? (
                <th scope="col" className="teams-th">
                  Floor
                </th>
              ) : null}
              <th scope="col" className="teams-th">
                <span className="visually-hidden">More</span>
              </th>
            </tr>
            <DayLoadHeader project={project} leadingColumns={leadingColumns} trailingColumns={trailingColumns} />
          </thead>
          <tbody onKeyDown={moveBetweenDayCells}>
            {rows}
            <QuickAddRow
              nameRef={props.quickAddNameRef}
              spacerColumns={grouped ? 1 : 3}
              trailingColumns={trailingColumns}
            />
          </tbody>
        </table>
      </div>
    </>
  )
}
