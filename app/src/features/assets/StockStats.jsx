import { ContentSection, FactGrid } from '../../components/content/ContentBlocks'
import { compactMoney } from './stockDetailModel'
import { money } from '../../ui/format'

function whole(value) {
  const num = Number(value)
  return Number.isFinite(num) ? Math.round(num).toLocaleString() : null
}

function shown(value) {
  return value == null || value === '' ? '—' : value
}

export default function StockStats({ stats, company, history }) {
  const last = history?.length ? history[history.length - 1] : null
  const cap = stats?.marketCap ?? company?.marketCap
  const items = [
    { key: 'cap', label: 'Market cap', value: cap == null ? '—' : compactMoney(cap) },
    { key: 'volume', label: 'Average volume', value: shown(stats?.avgVolume == null ? null : whole(stats.avgVolume)) },
    { key: 'high', label: '52-week high', value: shown(stats?.high52 == null ? null : money(stats.high52)) },
    { key: 'low', label: '52-week low', value: shown(stats?.low52 == null ? null : money(stats.low52)) },
    { key: 'day', label: 'Day range', value: last ? `${money(last.low)} – ${money(last.high)}` : '—' },
    { key: 'sector', label: 'Sector', value: shown(company?.sector) }
  ]
  return (
    <ContentSection title="Market statistics">
      <FactGrid items={items} columns={3} label="Market statistics" />
    </ContentSection>
  )
}
