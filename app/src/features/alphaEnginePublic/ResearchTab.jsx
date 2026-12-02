import { useSection } from './useSection'
import { loadResearch } from './data'
import { Chip, Hero, Section } from './parts'

const CHIP = { shipped: ['Live', 'pos'], passed: ['Passed', 'accent'], did_not_help: ["Didn't help", 'muted'], testing: ['Testing', 'warn'] }

export default function ResearchTab() {
  const ledger = useSection(loadResearch, [])
  return (
    <Section id="research" title="What we tested" state={ledger}
             lede="Each idea is tested on data the model never saw. Only passes change the ranges.">
      {(d) => {
        const ideas = [...d.ideas].sort((a, b) => String(b.date).localeCompare(String(a.date)))
        const n = (k) => ideas.filter((i) => i.verdict === k).length
        const passed = n('shipped') + n('passed')
        return (
          <>
            <Hero label="Ideas that passed" value={`${passed} of ${ideas.length}`}>
              <span>{n('shipped')} live · {n('passed')} passed, not live yet</span>
              <span className="tl-muted">{n('did_not_help')} didn't help · {n('testing')} testing</span>
            </Hero>
            <div className="aep-proportion" aria-hidden="true">
              {['shipped', 'passed', 'testing', 'did_not_help'].map((k) => (n(k) ? <span key={k} className={`aep-proportion__${k}`} style={{ flexGrow: n(k) }} /> : null))}
            </div>
            <ul className="aep-tests">
              {ideas.map((i) => {
                const [label, tone] = CHIP[i.verdict] ?? CHIP.testing
                return (
                  <li key={i.name}>
                    <details className="aep-test">
                      <summary>
                        <Chip tone={tone}>{label}</Chip>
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
          </>
        )
      }}
    </Section>
  )
}
