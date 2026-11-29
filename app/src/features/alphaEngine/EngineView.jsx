import { Button } from '../../components/ui'

export default function EngineView({ state, children }) {
  return (
    <div className="ae-view" aria-busy={state.loading || undefined}>
      {state.loading && !state.data ? <p className="ae-note">Loading…</p> : null}
      {state.error ? (
        <div className="tl-notice tl-notice--error tl-aligned-header" role="alert">
          <span>Could not load this view.</span>
          <Button type="button" variant="secondary" size="sm" onClick={state.retry}>Retry</Button>
        </div>
      ) : null}
      {state.data ? children : null}
    </div>
  )
}
