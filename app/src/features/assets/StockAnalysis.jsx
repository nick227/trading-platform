import { ContentSection } from '../../components/content/ContentBlocks'
import { readRecommendation } from './stockDetailModel'
import { PendingValue } from './PendingValue'

function pct(value) {
  const num = Number(value)
  if (!Number.isFinite(num)) return null
  const scaled = num <= 1 ? num * 100 : num
  return `${scaled.toFixed(1)}%`
}

function cell(pending, value) {
  return pending ? <PendingValue /> : value
}

export default function StockAnalysis({ regime, recommendation, accuracy, pending, accuracyPending }) {
  const rec = readRecommendation(recommendation)
  const regimeName = regime?.regime || regime?.state || regime?.name || null
  const hit = pct(accuracy?.hitRate)
  return (
    <ContentSection title="Alpha Engine" testId="stock-analysis">
      <dl className="tl-content-facts tl-content-facts--3">
        <div className="tl-content-fact"><dt>Recommendation</dt><dd>{cell(pending, rec?.action || '—')}</dd></div>
        <div className="tl-content-fact"><dt>Confidence</dt><dd>{cell(pending, rec?.confidence != null ? `${rec.confidence}%` : '—')}</dd></div>
        <div className="tl-content-fact"><dt>Regime</dt><dd>{cell(pending, regimeName || '—')}</dd></div>
        <div className="tl-content-fact"><dt>Hit rate</dt><dd>{cell(accuracyPending, hit || '—')}</dd></div>
      </dl>
      {rec?.thesis?.length > 0 && (
        <ul className="tl-stock-thesis">
          {rec.thesis.map(line => <li key={line}>{line}</li>)}
        </ul>
      )}
    </ContentSection>
  )
}
