import { describe, expect, it } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { buildTraderJournal } from '../traderJournal'
import TraderDecisionJournal from '../TraderDecisionJournal'
const data={research:[{id:'r1',createdAt:'2026-11-25T21:00:00Z',asOfSession:'2026-11-25',
  evidenceReferences:[{source:'filing',sourceItemId:'10q-1',asOf:'2026-11-25'}],
  decisions:[{symbol:'AAPL',action:'HOLD',thesis:'No safe entry',evidence:['Volume stayed light'],risks:['Volatility']}] }],
  orders:[{id:'o1',symbol:'AAPL',direction:'buy',status:'pending',createdAt:'2026-11-26T21:00:00Z'}]}
describe('recorded AI journal',()=>{
  it('never fabricates executions or causal links',()=>{
    const rows=buildTraderJournal(data)
    expect(rows).toHaveLength(2)
    expect(rows[0].kind).toBe('order')
    expect(rows[0].filled).toBe(false)
    expect(rows[1].thesis).toBe('No safe entry')
  })
  it('discards records without valid timestamps instead of inventing 1970 events',()=>{
    expect(buildTraderJournal({research:[],orders:[{id:'missing',symbol:'AAPL',direction:'buy'}]})).toEqual([])
  })
  it('labels paper orders and model proposals separately, with useful filters',()=>{
    render(<TraderDecisionJournal {...data}/>)
    expect(screen.getByText(/No filled quantity or price was confirmed/)).toBeInTheDocument()
    expect(screen.getByText('No safe entry')).toBeInTheDocument()
    expect(screen.getByText('Volume stayed light')).toBeInTheDocument()
    expect(screen.getByText('filing · 10q-1 · 2026-11-25')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button',{name:'AI decisions'}))
    expect(screen.queryByText(/No filled quantity/)).not.toBeInTheDocument()
    expect(screen.getByText(/research proposal does not confirm a trade/i)).toBeInTheDocument()
  })
})
