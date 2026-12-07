import { setupReadiness } from './setupTelemetry.js'

export default function DeskReadiness({ snapshot }) {
  const items = setupReadiness(snapshot)
  return (
    <section className="desk-readiness" aria-label="Setup readiness">
      {items.map(item => (
        <div key={item.label} className="desk-readiness-item">
          <p className="desk-readiness-label">{item.label}</p>
          <p className="desk-readiness-value">{item.value}</p>
        </div>
      ))}
    </section>
  )
}
