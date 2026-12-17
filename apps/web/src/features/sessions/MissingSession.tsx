import {Empty} from '../../ui/Section.tsx'
import {NewSession} from './NewSession.tsx'

/** A deep link to a session that does not exist (yet). */
export function MissingSession({name}: {name: string}) {
  return (
    <main className="home">
      <div className="home-inner">
        <section className="home-list">
          <Empty title={`There is no session called “${name}”`}>
            It may have been deleted, or an agent has not opened it yet. Create it here, or from a terminal with{' '}
            <code>exh --session {name} session.open</code>.
          </Empty>
        </section>
        <NewSession initialName={name} />
      </div>
    </main>
  )
}
