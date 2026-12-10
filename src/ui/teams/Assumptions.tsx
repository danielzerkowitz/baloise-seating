import type { Settings } from '../../domain/types'
import { dispatch } from '../../state/store'
import { PercentField } from './PercentField'

/** The number every day's count on this page is measured against: how many desks stay out
 *  of the planning. */
export function Assumptions({ settings }: { settings: Settings }) {
  return (
    <section className="teams-assumptions" aria-label="Assumptions">
      <div className="teams-assumptions__field">
        <PercentField
          label="Keep free"
          hint="Desks held back every day for visitors and people who come in on other days."
          min={0}
          max={50}
          share={settings.reserve}
          onChange={(reserve) => dispatch({ type: 'settings/update', patch: { reserve } }, { coalesce: 'reserve' })}
        />
      </div>
    </section>
  )
}
