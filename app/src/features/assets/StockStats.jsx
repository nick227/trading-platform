import { ContentSection, FactGrid } from '../../components/content/ContentBlocks'
import { compactMoney } from './stockDetailModel'
import { money } from '../../ui/format'
import { PendingValue } from './PendingValue'

function whole(value) {
  const num = Number(value)
  return Number.isFinite(num) ? Math.round(num).toLocaleString() : null
}

function shown(value) {
  return value == null || value === '' ? '—' : value
}

function cell(pending, value) {
  return pending ? <PendingValue /> : value
}

export default function StockStats({ stats, company, history, pending, chartLoading }) {
  const last = history?.length ? history[history.length - 1] : null
  const cap = stats?.marketCap ?? company?.marketCap
  const items = [
    { key: 'cap', label: 'Market cap', value: cell(pending, cap == null ? '—' : compactMoney(cap)) },
    { key: 'volume', label: 'Average volume', value: cell(pending, shown(stats?.avgVolume == null ? null : whole(stats.avgVolume))) },
    { key: 'high', label: '52-week high', value: cell(pending, shown(stats?.high52 == null ? null : money(stats.high52))) },
    { key: 'low', label: '52-week low', value: cell(pending, shown(stats?.low52 == null ? null : money(stats.low52))) },
    { key: 'day', label: 'Day range', value: cell(chartLoading && !last, last ? `${money(last.low)} – ${money(last.high)}` : '—') },
    { key: 'sector', label: 'Sector', value: cell(pending, shown(company?.sector)) }
  ]
  return (
    <ContentSection title="Market statistics">
      <FactGrid items={items} columns={3} label="Market statistics" />
    </ContentSection>
  )
}
