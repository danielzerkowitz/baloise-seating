import type { Project, Team } from '../../domain/types'
import { Dialog, Field } from '../primitives'
import { ArtSelect, DomainSelect } from './OrgSelects'
import { teamLabel } from './teamActions'

/** Where one team belongs: its domain and its ART. The grouped table has no columns for
 *  them (the headings say it), so this is where a team is moved to another heading. Open
 *  while `team` is given. A choice applies at once, like every field of a team's row. */
export function TeamOrgDialog(props: { project: Project; team: Team | null; onClose: () => void }) {
  const { project, team, onClose } = props
  return (
    <Dialog
      open={team !== null}
      onClose={onClose}
      title={team ? `Domain and ART of ${teamLabel(team)}` : 'Domain and ART'}
      footer={
        <button type="button" className="btn btn--primary" onClick={onClose}>
          Done
        </button>
      }
    >
      {team ? (
        <div className="teams-org-fields">
          <Field label="Domain">{({ id }) => <DomainSelect id={id} project={project} team={team} />}</Field>
          <Field label="ART" hint="A team on an ART is in that ART's domain.">
            {({ id }) => <ArtSelect id={id} project={project} team={team} />}
          </Field>
        </div>
      ) : null}
    </Dialog>
  )
}
