import { PLAYBOOKS } from './playbooks.js'

export default function PlaybookSwitcher({ value, onChange }) {
  return (
    <div className="desk-playbook-pill" role="group" aria-label="Playbook">
      {PLAYBOOKS.map(item => (
        <button
          key={item.id}
          type="button"
          className={`desk-playbook-pill-btn${value === item.id ? ' is-active' : ''}`}
          aria-pressed={value === item.id}
          onClick={() => onChange(item.id)}
        >
          {item.pill}
        </button>
      ))}
    </div>
  )
}
