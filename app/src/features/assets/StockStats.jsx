import { ContentSection, FactGrid } from '../../components/content/ContentBlocks'
import { compactMoney } from './stockDetailModel'
import { money } from '../../ui/format'

function whole(value) {
  const num = Number(value)
  return Number.isFinite(num) ? Math.round(num).toLocaleString() : null
}

export default function StockStats({ stats, company, history }) {
  const last = history?.length ? history[history.length - 1] : null
  const items = [
    { key: 'cap', label: 'Market cap', value: (stats?.marketCap || company?.marketCap) ? compactMoney(stats?.marketCap || company?.marketCap) : null },
    { key: 'volume', label: 'Average volume', value: stats?.avgVolume ? whole(stats.avgVolume) : null },
    { key: 'high', label: '52-week high', value: stats?.high52 ? money(stats.high52) : null },
    { key: 'low', label: '52-week low', value: stats?.low52 ? money(stats.low52) : null },
    { key: 'day', label: 'Day range', value: last ? `${money(last.low)} – ${money(last.high)}` : null },
    { key: 'sector', label: 'Sector', value: company?.sector || null }
  ].filter(item => item.value)
  if (!items.length) return null
  return (
    <ContentSection title="Market statistics">
      <FactGrid items={items} columns={3} label="Market statistics" />
    </ContentSection>
  )
}
