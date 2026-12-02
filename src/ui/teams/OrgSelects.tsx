import { artsOf } from '../../domain/model'
import type { TeamPatch } from '../../domain/reducer'
import type { Id, Project, Team } from '../../domain/types'
import { dispatch } from '../../state/store'
import { teamLabel } from './teamActions'

/* The two fields that place a team in the organisation: in a row of the flat table, and in
   the dialog the grouped table opens instead. */

/** The value of the option that opens the dialog for editing domains and ARTs; never an id. */
const EDIT_ORG = '#edit'
const NONE = '–'

interface OrgSelectProps {
  project: Project
  team: Team
  id?: string
  className?: string
  /** Opens the dialog for editing the domains and ARTs. Without it the option is left out. */
  onEditOrg?: () => void
}

function update(team: Team, patch: TeamPatch, field: string): void {
  dispatch({ type: 'team/update', id: team.id, patch }, { coalesce: `team-${field}-${team.id}` })
}

/** The ARTs a team can be put on. A team in a domain picks one of that domain's ARTs (to
 *  change domain, it changes the domain first). A team in no domain can pick any ART, and
 *  so joins the ART's domain: the ARTs are listed under their domains. */
function artChoices(project: Project, domainId: Id | null) {
  const option = (art: { id: Id; name: string }) => (
    <option key={art.id} value={art.id}>
      {art.name.trim() || 'Unnamed ART'}
    </option>
  )
  if (domainId !== null) return artsOf(project, domainId).map(option)
  const loose = artsOf(project, null)
  return (
    <>
      {loose.map(option)}
      {project.domains.map((domain) => {
        const arts = artsOf(project, domain.id)
        return arts.length > 0 ? (
          <optgroup key={domain.id} label={domain.name.trim() || 'Unnamed domain'}>
            {arts.map(option)}
          </optgroup>
        ) : null
      })}
    </>
  )
}

export function DomainSelect(props: OrgSelectProps) {
  const { project, team, onEditOrg } = props
  return (
    <select
      id={props.id}
      className={props.className ?? 'select'}
      aria-label={props.id ? undefined : `Domain of ${teamLabel(team)}`}
      value={team.domainId ?? ''}
      onChange={(event) => {
        if (event.target.value === EDIT_ORG) onEditOrg?.()
        else update(team, { domainId: event.target.value || null }, 'domain')
      }}
    >
      <option value="">{NONE}</option>
      {project.domains.map((domain) => (
        <option key={domain.id} value={domain.id}>
          {domain.name.trim() || 'Unnamed domain'}
        </option>
      ))}
      {onEditOrg ? <option value={EDIT_ORG}>Edit domains and ARTs…</option> : null}
    </select>
  )
}

export function ArtSelect(props: OrgSelectProps) {
  const { project, team, onEditOrg } = props
  return (
    <select
      id={props.id}
      className={props.className ?? 'select'}
      aria-label={props.id ? undefined : `ART of ${teamLabel(team)}`}
      value={team.artId ?? ''}
      onChange={(event) => {
        if (event.target.value === EDIT_ORG) onEditOrg?.()
        else update(team, { artId: event.target.value || null }, 'art')
      }}
    >
      <option value="">{NONE}</option>
      {artChoices(project, team.domainId)}
      {onEditOrg ? <option value={EDIT_ORG}>Edit domains and ARTs…</option> : null}
    </select>
  )
}
