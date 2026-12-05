/** How strong the evidence behind a research claim is. Classes come from the research ledger. */
const EVIDENCE_CLASS_LABEL = Object.freeze({
  validated: 'Validated', supported: 'Supported', rejected: 'Rejected idea', experimental: 'Experimental',
  measured: 'Measured', descriptive: 'Descriptive', absent: 'No evidence',
})
const EVIDENCE_CLASS_TITLE = Object.freeze({
  validated: 'Passed Alpha Engine validation on held-out data',
  supported: 'Supported by Alpha Engine research, not yet validated out of sample',
  rejected: 'Alpha Engine tested this idea and it failed',
  experimental: 'Still being tested by Alpha Engine',
  measured: 'A measured fact: a calibrated range, base rate or statistic',
  descriptive: 'Describes current conditions; not a forecast',
  absent: 'No evidence available',
})

export default function EvidenceChip({ evidenceClass }) {
  if (!evidenceClass) return null
  return (
    <span className={`tl-evidence-chip tl-evidence-chip--${evidenceClass}`} title={EVIDENCE_CLASS_TITLE[evidenceClass]}>
      {EVIDENCE_CLASS_LABEL[evidenceClass] ?? evidenceClass}
    </span>
  )
}
