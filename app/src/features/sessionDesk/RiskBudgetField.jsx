export default function RiskBudgetField({ value, onChange }) {
  return (
    <label className="desk-risk-budget">
      <span>Risk budget $</span>
      <input
        type="number"
        min="0"
        step="50"
        inputMode="decimal"
        placeholder="Optional"
        value={value ?? ''}
        onChange={event => {
          const raw = event.target.value
          onChange(raw === '' ? null : Number(raw))
        }}
      />
    </label>
  )
}