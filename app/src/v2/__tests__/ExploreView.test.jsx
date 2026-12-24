import { useState } from 'react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { ExploreView } from '../ExploreView.jsx'

// Actual research_result/v1 fixture shapes from alpha-engine/research/fixtures/explore/
const WTI_XLE_SUPPORTED = {
  contract: 'research_result/v1',
  kind: 'comparison',
  id: 'wti_xle_v2',
  claim_level: 'independently_validated',
  comparison_period: { start: '2011-04-07', end: '2023-11-30' },
  relationships: [
    {
      left_dataset_id: 'alfred:DCOILWTICO',
      left_name: 'WTI crude oil price',
      right_dataset_id: 'etf:XLE',
      right_name: 'Energy sector ETF',
      method: 'spearman',
      lag: 0,
      direction: 'move together',
      strength: 'weak',
      relationship_strength: 0.21561950655858797,
      observation_count: 654,
      sample: { n_paired: 654 },
      validation_status: 'supported',
      chart: {
        dates: ['2011-04-14', '2011-06-16', '2011-08-18', '2011-10-20'],
        left: [-0.019, -0.02, 0.092, 0.036],
        right: [-0.036, -0.035, -0.031, 0.011],
        sampled_every: 9,
      },
    },
  ],
}

const SPY_UNRATE_UNSUPPORTED = {
  contract: 'research_result/v1',
  kind: 'comparison',
  id: 'spy_unrate_v1',
  claim_level: 'exploratory',
  comparison_period: { start: '2015-07-01', end: '2023-11-30' },
  relationships: [
    {
      left_dataset_id: 'etf:SPY',
      left_name: 'S&P 500 ETF',
      right_dataset_id: 'alfred:UNRATE',
      right_name: 'Unemployment rate',
      method: 'pearson',
      lag: 0,
      direction: 'move together',
      strength: 'weak',
      relationship_strength: 0.15782564465525256,
      observation_count: 101,
      sample: { n_paired: 101 },
      validation_status: 'not_supported',
      chart: {
        dates: ['2015-07-06', '2015-09-08', '2015-11-09', '2016-01-11'],
        left: [-0.004, -0.062, 0.048, -0.072],
        right: [-0.2, -0.2, -0.1, 0.0],
        sampled_every: 2,
      },
    },
  ],
}

const CATALOG_RESPONSE = {
  datasets: [
    { dataset_id: 'alfred:DCOILWTICO', name: 'WTI crude oil price', frequency: 'daily', knowable: true, eligible: true, visibility: 'catalog' },
    { dataset_id: 'etf:XLE', name: 'Energy sector ETF', frequency: 'daily', knowable: true, eligible: true, visibility: 'catalog' },
    { dataset_id: 'alfred:UNRATE', name: 'Unemployment rate', frequency: 'monthly', knowable: true, eligible: true, visibility: 'catalog' },
  ],
  private: [],
  catalog_status: 'ready',
  service: { mode: 'queue', worker: 'online', message: 'Research worker is online.' },
}

const EXAMPLES_RESPONSE = {
  examples: [
    { id: 'wti_xle_v2', title: 'WTI crude oil and the energy sector ETF', supported: true, unsupported: true },
    { id: 'spy_unrate_v1', title: 'S&P 500 ETF and unemployment rate', supported: false, unsupported: true },
  ],
}

function Harness({ initialId = null }) {
  const [selected, setSelected] = useState(initialId)
  return <ExploreView selectedDatasetId={selected} onSelectDataset={setSelected} />
}

function mockResearchFetch(handlers) {
  const calls = []
  globalThis.fetch = vi.fn(async (input, init = {}) => {
    const url = new URL(String(input), 'http://localhost')
    const method = init.method ?? 'GET'
    const key = `${method} ${url.pathname}`
    const body = init.body ? JSON.parse(init.body) : null
    calls.push({ key, search: url.search, body })
    const fn = handlers[key]
    if (!fn) {
      return { ok: false, status: 404, statusText: 'Not Found', json: async () => ({ error: 'Not Found' }) }
    }
    const [payload, status = 200] = await fn({ url, body })
    return { ok: status < 400, status, statusText: '', json: async () => payload }
  })
  return calls
}

function baseHandlers(overrides = {}) {
  return {
    'GET /api/research/datasets': () => [CATALOG_RESPONSE],
    'GET /api/research/examples': () => [EXAMPLES_RESPONSE],
    'GET /api/research/datasets/etf%3AXLE': () => [{ dataset_id: 'etf:XLE', name: 'Energy sector ETF', frequency: 'daily', knowable: true, n: 3184, start: '2011-04-07', end: '2023-11-30' }],
    'GET /api/research/datasets/etf%3AXLE/preview': () => [{
      dataset_id: 'etf:XLE',
      n: 3184,
      series: { dates: ['2011-04-07', '2017-01-03', '2023-11-30'], values: [40.2, 62.5, 84.1], sampled_every: 1000 },
    }],
    'GET /api/research/datasets/alfred%3ADCOILWTICO': () => [{ dataset_id: 'alfred:DCOILWTICO', name: 'WTI crude oil price', frequency: 'daily', knowable: true, n: 655, start: '2011-04-07', end: '2023-11-30' }],
    'GET /api/research/datasets/alfred%3ADCOILWTICO/preview': () => [{
      dataset_id: 'alfred:DCOILWTICO',
      n: 655,
      preview_rows: [
        { applies_at: '2011-04-07', value: 110.3 },
        { applies_at: '2011-04-08', value: 112.7 },
        { applies_at: '2011-04-11', value: 109.9 },
      ],
    }],
    'GET /api/research/datasets/alfred%3AUNRATE': () => [{ dataset_id: 'alfred:UNRATE', name: 'Unemployment rate', frequency: 'monthly', knowable: true, n: 102, start: '2015-07-01', end: '2023-11-30' }],
    'GET /api/research/datasets/alfred%3AUNRATE/preview': () => [{
      dataset_id: 'alfred:UNRATE',
      n: 102,
      series: { dates: ['2015-07-01', '2019-07-01', '2023-11-01'], values: [5.2, 3.7, 3.7], sampled_every: 50 },
    }],
    ...overrides,
  }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('ExploreView (MR 7A)', () => {
  it('auto-selects the first eligible dataset, renders a full-history chart, and filters the rail by search', async () => {
    mockResearchFetch(baseHandlers())
    render(<Harness />)

    expect(await screen.findByRole('heading', { name: 'Energy sector ETF' })).toBeInTheDocument()
    expect(await screen.findByRole('img', { name: 'Energy sector ETF historical chart' })).toBeInTheDocument()
    expect(screen.queryByText(/Showing first/i)).not.toBeInTheDocument()

    const search = screen.getByRole('searchbox', { name: 'Search data series' })
    fireEvent.change(search, { target: { value: 'wti' } })
    const listbox = screen.getByRole('listbox', { name: 'Available data series' })
    expect(within(listbox).getByRole('option', { name: 'WTI crude oil price' })).toBeInTheDocument()
    expect(within(listbox).queryByRole('option', { name: 'Energy sector ETF' })).not.toBeInTheDocument()
  })

  it('shows a quiet honesty caption when the backend only returns partial preview_rows', async () => {
    mockResearchFetch(baseHandlers())
    render(<Harness initialId="alfred:DCOILWTICO" />)

    expect(await screen.findByRole('heading', { name: 'WTI crude oil price' })).toBeInTheDocument()
    expect(await screen.findByText('Showing first 3 of 655 observations.')).toBeInTheDocument()
  })

  it('opens real starter examples and separates Weak strength from Supported / Not supported reliability', async () => {
    mockResearchFetch(baseHandlers({
      'GET /api/research/examples/wti_xle_v2': () => [{ id: 'wti_xle_v2', title: 'WTI crude oil and the energy sector ETF', result: WTI_XLE_SUPPORTED }],
      'GET /api/research/examples/spy_unrate_v1': () => [{ id: 'spy_unrate_v1', title: 'S&P 500 ETF and unemployment rate', result: SPY_UNRATE_UNSUPPORTED }],
    }))
    render(<Harness />)

    fireEvent.click(await screen.findByRole('button', { name: 'WTI crude oil and the energy sector ETF' }))
    expect(await screen.findByRole('heading', { name: 'WTI crude oil price and Energy sector ETF' })).toBeInTheDocument()
    expect(screen.getByText('Weak')).toBeInTheDocument()
    expect(screen.getByText('Historically supported')).toBeInTheDocument()
    expect(screen.getByText('Moved together')).toBeInTheDocument()
    expect(screen.getByText('654')).toBeInTheDocument()
    expect(screen.queryByText('Separate vertical scales')).not.toBeInTheDocument()
    const chartImg = screen.getByRole('img', { name: 'WTI crude oil price and Energy sector ETF historical chart' })
    expect(within(chartImg).getByText('WTI crude oil price')).toBeInTheDocument()
    expect(within(chartImg).getByText('Energy sector ETF')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'S&P 500 ETF and unemployment rate' }))
    expect(await screen.findByRole('heading', { name: 'S&P 500 ETF and Unemployment rate' })).toBeInTheDocument()
    expect(screen.getByText('Weak')).toBeInTheDocument()
    expect(screen.getByText('Not statistically supported')).toBeInTheDocument()
    expect(screen.getByText(/do not establish causation/i)).toBeInTheDocument()
  })

  it('submits Compare and displays the completed comparison result from the real contract', async () => {
    const calls = mockResearchFetch(baseHandlers({
      'POST /api/research/jobs': () => [{ job_id: 'job_cmp1', operation: 'compare', status: 'completed', result_id: 'res_cmp1' }],
      'GET /api/research/results/res_cmp1': () => [WTI_XLE_SUPPORTED],
    }))
    render(<Harness initialId="alfred:DCOILWTICO" />)

    await screen.findByRole('heading', { name: 'WTI crude oil price' })
    fireEvent.click(screen.getByRole('button', { name: 'Compare' }))
    fireEvent.click(screen.getByRole('button', { name: 'Run' }))

    expect(await screen.findByRole('heading', { name: 'WTI crude oil price and Energy sector ETF' })).toBeInTheDocument()
    const submit = calls.find((c) => c.key === 'POST /api/research/jobs')
    expect(submit?.body).toMatchObject({
      operation: 'compare',
      configuration: { left: { dataset_id: 'alfred:DCOILWTICO' } },
    })
  })

  it('submits Discover, groups multiple method/lag rows into one row per dataset, and opens row chart', async () => {
    mockResearchFetch(baseHandlers({
      'POST /api/research/jobs': () => [{ job_id: 'job_disc1', operation: 'discover', status: 'completed', result_id: 'res_disc1' }],
      'GET /api/research/results/res_disc1': () => [{
        contract: 'research_result/v1',
        kind: 'discovery',
        id: 'disc_1',
        comparison_period: { start: '2015-07-01', end: '2023-11-30' },
        relationships: [
          { ...WTI_XLE_SUPPORTED.relationships[0], method: 'spearman', lag: 0 },
          { ...WTI_XLE_SUPPORTED.relationships[0], method: 'pearson', lag: 1, validation_status: 'not_supported' },
          {
            ...SPY_UNRATE_UNSUPPORTED.relationships[0],
            left_dataset_id: 'alfred:DCOILWTICO',
            left_name: 'WTI crude oil price',
          },
        ],
      }],
    }))
    render(<Harness initialId="alfred:DCOILWTICO" />)

    await screen.findByRole('heading', { name: 'WTI crude oil price' })
    fireEvent.click(screen.getByRole('button', { name: 'Discover' }))

    expect(await screen.findByRole('heading', { name: 'WTI crude oil price — Related data' })).toBeInTheDocument()
    const rows = screen.getAllByRole('row')
    // 1 header row + 2 grouped dataset rows (NOT 3 test rows)
    expect(rows).toHaveLength(3)
    expect(screen.getByText('Historically supported')).toBeInTheDocument()
    expect(screen.getByText('Not statistically supported')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Energy sector ETF' }))
    expect(await screen.findByRole('heading', { name: 'WTI crude oil price and Energy sector ETF' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Back to results' })).toBeInTheDocument()
  })

  it('imports a pasted CSV dataset with a friendly title and opens it immediately', async () => {
    const calls = mockResearchFetch(baseHandlers({
      'POST /api/research/datasets/preview': () => [{
        proposal: {
          columns: ['date', 'visits'],
          frequency: 'monthly',
          ambiguities: [],
          mapping: { applies_at: 'date', values: ['visits'], availability: 'unknown' },
        },
        preview_rows: [
          { date: '2022-01-01', visits: 120 },
          { date: '2022-02-01', visits: 135 },
        ],
      }],
      'POST /api/research/datasets': () => [{ dataset_id: 'user:my_site_visits', frequency: 'monthly', knowable: false }],
      'PATCH /api/research/datasets/user%3Amy_site_visits': () => [{ dataset_id: 'user:my_site_visits', title: 'My site visits' }],
      'GET /api/research/datasets/user%3Amy_site_visits': () => [{ dataset_id: 'user:my_site_visits', name: 'My site visits', frequency: 'monthly', knowable: false, n: 2 }],
      'GET /api/research/datasets/user%3Amy_site_visits/preview': () => [{
        dataset_id: 'user:my_site_visits',
        n: 2,
        preview_rows: [
          { applies_at: '2022-01-01', value: 120 },
          { applies_at: '2022-02-01', value: 135 },
        ],
      }],
    }))
    render(<Harness />)

    await screen.findByRole('heading', { name: 'Energy sector ETF' })
    fireEvent.click(screen.getByRole('button', { name: 'Import' }))
    fireEvent.click(screen.getByRole('button', { name: 'Paste rows' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Paste CSV or tab-separated data' }), {
      target: { value: 'date,visits\n2022-01-01,120\n2022-02-01,135' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Preview data' }))

    const nameInput = await screen.findByLabelText('Name')
    fireEvent.change(nameInput, { target: { value: 'My site visits' } })
    expect(screen.getByText(/release timing is not specified/i)).toBeInTheDocument()

    const dialog = screen.getByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Import' }))

    expect(await screen.findByRole('heading', { name: 'My site visits' })).toBeInTheDocument()
    const importCall = calls.find((c) => c.key === 'POST /api/research/datasets')
    expect(importCall?.body?.name).toBe('my_site_visits')
    expect(calls.some((c) => c.key === 'PATCH /api/research/datasets/user%3Amy_site_visits')).toBe(true)
  })

  it('handles offline / 503 catalog responses calmly while keeping starter examples usable', async () => {
    mockResearchFetch({
      'GET /api/research/datasets': () => [{
        error: 'Research service unavailable',
        service: { mode: 'proxy', worker: 'offline', message: 'The local Research API is unreachable.' },
      }, 503],
      'GET /api/research/examples': () => [EXAMPLES_RESPONSE],
      'GET /api/research/examples/wti_xle_v2': () => [{ id: 'wti_xle_v2', title: 'WTI crude oil and the energy sector ETF', result: WTI_XLE_SUPPORTED }],
    })
    render(<Harness />)

    expect(await screen.findByRole('status')).toHaveTextContent('The local Research API is unreachable.')
    fireEvent.click(await screen.findByRole('button', { name: 'WTI crude oil and the energy sector ETF' }))
    expect(await screen.findByRole('heading', { name: 'WTI crude oil price and Energy sector ETF' })).toBeInTheDocument()
    expect(screen.getByText('Historically supported')).toBeInTheDocument()
  })
})
