import { useSection } from './useSection'
import { CHIP, loadResearch } from './data'
import { Chip, Section } from './parts'

const CHIP_LABEL = { passed: 'Passed', failed: 'Failed', testing: 'Testing' }
const CHIP_TONE = { passed: 'pos', failed: 'muted', testing: 'warn' }

export default function ResearchTab() {
  const ledger = useSection(loadResearch, [])
  return (
    <Section id="research" title="What we tested" state={ledger}
             lede="Every idea is tested on data the model never saw before it can change the numbers above.">
      {(d) => {
        const ideas = [...d.ideas].sort((a, b) => String(b.date).localeCompare(String(a.date)))
        const count = (k) => ideas.filter((i) => (CHIP[i.verdict] ?? 'testing') === k).length
        return (
          <>
            <div className="aep-stats">
              <div className="aep-stat"><span className="aep-stat__n">{ideas.length}</span><span className="aep-stat__l">ideas tested</span></div>
              <div className="aep-stat"><span className="aep-stat__n aep-pos">{count('passed')}</span><span className="aep-stat__l">passed</span></div>
              <div className="aep-stat"><span className="aep-stat__n">{count('failed')}</span><span className="aep-stat__l">failed</span></div>
              <div className="aep-stat"><span className="aep-stat__n aep-warn">{count('testing')}</span><span className="aep-stat__l">still testing</span></div>
            </div>
            <ul className="aep-tests">
              {ideas.map((i) => {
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
          </>
        )
      }}
    </Section>
  )
}
