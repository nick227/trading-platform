import { ADHERENCE_LABEL, ADHERENCE_STATUSES } from './copy.js'

export default function AdherenceTriad({ value, busy, disabled, onChange }) {
  return (
    <div className="desk-adherence" role="group" aria-label="Session adherence">
      {ADHERENCE_STATUSES.map(status => (
        <button
          key={status}
          type="button"
          className={`desk-adherence-btn${value === status ? ' is-active' : ''}`}
          aria-pressed={value === status}
          disabled={busy || disabled}
          onClick={() => onChange(value === status ? null : status)}
        >
          {ADHERENCE_LABEL[status]}
        </button>
      ))}
    </div>
  )
}
