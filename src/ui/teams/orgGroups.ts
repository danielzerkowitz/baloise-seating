import { isTeamDay, seatsNeeded } from '../../domain/model'
import { WEEKDAYS, type Art, type Domain, type Project, type Team, type Weekday } from '../../domain/types'

/* The team list as the organisation has it: domains, in them ARTs, in them teams. Used by
   the grouped Teams table. Everything keeps the planner's order: domains and ARTs as they
   are listed under "Domains and ARTs", teams as they are in the team list. */

/** An ART and its teams. `art` is null for the teams of a domain that are on no ART, when
 *  the domain also has ARTs: they get a section of their own, so every team has a heading. */
export interface ArtGroup {
  key: string
  art: Art | null
  name: string
  teams: Team[]
}

/** A domain, its ARTs and its teams. `domain` is null for what is in no domain. */
export interface DomainGroup {
  key: string
  domain: Domain | null
  name: string
  /** The sections under the domain's heading. Empty when the domain has no ART. */
  arts: ArtGroup[]
  /** The teams right under the domain's heading: those of a domain without ARTs. */
  teams: Team[]
  /** Every team of the domain, in team-list order. */
  all: Team[]
}

export function groupByOrg(project: Project): DomainGroup[] {
  const groups: DomainGroup[] = []
  for (const domain of [...project.domains, null]) {
    const domainId = domain?.id ?? null
    const domainKey = `domain:${domainId ?? '-'}`
    const all = project.teams.filter((team) => team.domainId === domainId)
    const arts: ArtGroup[] = project.arts
      .filter((art) => art.domainId === domainId)
      .map((art) => ({
        key: `art:${art.id}`,
        art,
        name: art.name.trim() || 'Unnamed ART',
        teams: all.filter((team) => team.artId === art.id),
      }))
    const loose = all.filter((team) => team.artId === null)
    // What is in no domain is only worth a heading when there is something in it.
    if (domain === null && all.length === 0 && arts.length === 0) continue
    if (arts.length > 0 && loose.length > 0) {
      arts.push({ key: `art:-:${domainKey}`, art: null, name: 'No ART', teams: loose })
    }
    groups.push({
      key: domainKey,
      domain,
      name: domain ? domain.name.trim() || 'Unnamed domain' : 'No domain',
      arts,
      teams: arts.length > 0 ? [] : loose,
      all,
    })
  }
  return groups
}

/** What a heading says about its teams. */
export interface GroupTotals {
  teams: number
  people: number
  /** The seats needed on each weekday by the teams that are in on it. */
  perDay: Record<Weekday, number>
}

export function groupTotals(project: Project, teams: readonly Team[]): GroupTotals {
  const perDay = { mon: 0, tue: 0, wed: 0, thu: 0, fri: 0 }
  let people = 0
  for (const team of teams) {
    people += team.size
    const seats = seatsNeeded(team, project.settings)
    for (const day of WEEKDAYS) if (isTeamDay(team, day)) perDay[day] += seats
  }
  return { teams: teams.length, people, perDay }
}

/** How far the grouped table is opened: down to the domains, the ARTs or the teams. */
export type OrgLevel = 'domains' | 'arts' | 'teams'

/** The headings to collapse so that the table shows exactly this level. */
export function collapsedFor(groups: readonly DomainGroup[], level: OrgLevel): string[] {
  if (level === 'teams') return []
  if (level === 'domains') return groups.map((group) => group.key)
  return groups.flatMap((group) => group.arts.map((art) => art.key))
}

/** The level the table shows, or null when the planner has opened and closed headings by
 *  hand and it is none of them. */
export function levelOf(groups: readonly DomainGroup[], collapsed: readonly string[]): OrgLevel | null {
  const present = new Set(groups.flatMap((group) => [group.key, ...group.arts.map((art) => art.key)]))
  const closed = collapsed.filter((key) => present.has(key)).sort()
  for (const level of ['teams', 'arts', 'domains'] as const) {
    const wanted = collapsedFor(groups, level).sort()
    if (wanted.length === closed.length && wanted.every((key, index) => key === closed[index])) return level
  }
  return null
}
