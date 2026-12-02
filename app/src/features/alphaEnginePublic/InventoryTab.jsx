import { useSection } from './useSection'
import { CHIP, loadCapabilities, loadWhatWeTested } from './data'
import { Chip, Section } from './parts'

const STATUS_TONE = { live: 'pos', shadow: 'muted', testing: 'warn', retired: 'muted' }
const CHIP_LABEL = { passed: 'Passed', failed: 'Failed', testing: 'Testing' }
const CHIP_TONE = { passed: 'pos', failed: 'muted', testing: 'warn' }
const date = (iso) => (iso ? new Date(iso).toISOString().slice(0, 10) : '—')

function accuracy(a) {
  if (!a) return '—'
  if (a.metric === 'coverage80') return `${Math.round(a.value * 100)}% held · target 80%`
  if (a.metric === 'validated') return `${a.value} of ${a.n} validated`
  return String(a.value)
}

function Capabilities() {
  const caps = useSection(loadCapabilities, [])
  return (
    <Section id="capabilities" title="Capabilities" state={caps}>
      {(d) => (
        <div className="aep-scroll">
          <table className="aep-table aep-caps">
            <thead><tr><th>Capability</th><th>Status</th><th>Accuracy</th><th className="tl-num">Coverage</th><th>Updated</th><th>Method</th></tr></thead>
            <tbody>
              {d.capabilities.map((c) => (
                <tr key={c.id}>
                  <td className="aep-table__sym">{c.name}</td>
                  <td><Chip tone={STATUS_TONE[c.status] ?? 'muted'}>{c.status}</Chip></td>
                  <td className="tl-num">{accuracy(c.accuracy)}</td>
                  <td className="tl-num">{c.coverage ? `${c.coverage.count.toLocaleString('en-US')} ${c.coverage.unit}` : '—'}</td>
                  <td className="tl-num">{date(c.updatedAt)}</td>
                  <td><code className="aep-method">{c.method}</code></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  )
}

function Tests() {
  const tests = useSection(loadWhatWeTested, [])
  return (
    <Section id="tests" title="What's being tested" state={tests}>
      {(d) => (
        <ul className="aep-tests">
          {[...d.ideas].sort((a, b) => String(b.date).localeCompare(String(a.date))).map((i) => {
            const chip = CHIP[i.verdict] ?? 'testing'
            return (
              <li key={i.name}>
                <details className="aep-test">
                  <summary>
                    <Chip tone={CHIP_TONE[chip]}>{CHIP_LABEL[chip]}</Chip>
                    <span className="aep-test__name">{i.name}</span>
                    <span className="aep-test__date tl-num">{i.date}</span>
                  </summary>
                  <dl className="aep-test__body">
                    <dt>Idea</dt><dd>{i.claim}</dd>
                    <dt>Test</dt><dd>{i.test}</dd>
                    <dt>Result</dt><dd>{i.result}</dd>
                  </dl>
                </details>
              </li>
            )
          })}
        </ul>
      )}
    </Section>
  )
}

export default function InventoryTab() {
  return (
    <>
      <Capabilities />
      <Tests />
    </>
  )
}
