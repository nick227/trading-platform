import { ContentSection } from '../../components/content/ContentBlocks'
import { readRecommendation } from './stockDetailModel'

function pct(value) {
  const num = Number(value)
  if (!Number.isFinite(num)) return null
  const scaled = num <= 1 ? num * 100 : num
  return `${scaled.toFixed(1)}%`
}

export default function StockAnalysis({ regime, recommendation, accuracy }) {
  const rec = readRecommendation(recommendation)
  const regimeName = regime?.regime || regime?.state || regime?.name || null
  const hit = pct(accuracy?.hitRate)
  return (
    <ContentSection title="Alpha Engine" testId="stock-analysis">
      <dl className="tl-content-facts tl-content-facts--3">
        <div className="tl-content-fact"><dt>Recommendation</dt><dd>{rec?.action || '—'}</dd></div>
        <div className="tl-content-fact"><dt>Confidence</dt><dd>{rec?.confidence != null ? `${rec.confidence}%` : '—'}</dd></div>
        <div className="tl-content-fact"><dt>Regime</dt><dd>{regimeName || '—'}</dd></div>
        <div className="tl-content-fact"><dt>Hit rate</dt><dd>{hit || '—'}</dd></div>
      </dl>
      {rec?.thesis?.length > 0 && (
        <ul className="tl-stock-thesis">
          {rec.thesis.map(line => <li key={line}>{line}</li>)}
        </ul>
      )}
    </ContentSection>
  )
}
