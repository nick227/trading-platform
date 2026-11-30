import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import TasksPage from '../TasksPage'
import TaskHistory from '../TaskHistory'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))

vi.mock('../../../api/client', () => ({ get: vi.fn(), post: vi.fn(async () => ({})) }))

import { get, post } from '../../../api/client'

const tasks = {
  tasks: [
    {
      id: 'discovery',
      task: 'discovery',
      schedule: 'daily after 22:00 UTC',
      last_run: '2026-11-28T22:10:00+00:00',
      last_result: 'succeeded',
      total_runs: 3,
      dataset_status: 'current',
      results: [{ dataset: 'discovery_candidates', section: 'discovery' }],
    },
    {
      id: 'daily_pipeline',
      task: 'daily_pipeline',
      schedule: 'daily after 21:00 UTC',
      last_run: null,
      last_result: null,
      total_runs: null,
      dataset_status: 'inactive',
      results: [{ dataset: 'price_bars', section: 'market' }],
    },
    {
      id: 'research_publisher',
      task: 'research_publisher',
      schedule: 'every 30 minutes',
      last_run: '2026-11-28T22:40:00+00:00',
      last_result: 'HEALTHY',
      total_runs: 4,
      dataset_status: 'current',
      enabled: true,
      results: [{ dataset: 'research_publications', section: '' }],
    },
  ],
}

function renderTasks() {
  return render(
    <MemoryRouter initialEntries={['/admin/tasks']}>
      <Routes>
        <Route path="/admin/tasks" element={<TasksPage />} />
        <Route path="/admin/tasks/:taskId" element={<TaskHistory />} />
      </Routes>
    </MemoryRouter>
  )
}

describe('Tasks', () => {
  it('links each task to its history and each result to the dataset', async () => {
    get.mockImplementation((path) => {
      if (path === '/alpha-engine/console/tasks/discovery') {
        return Promise.resolve({
          task: {
            ...tasks.tasks[0],
            history_table: 'research_runs',
            history_columns: ['started_at', 'state', 'attempt'],
          },
          runs: {
            dataset_status: 'current',
            total: 1,
            limit: 25,
            offset: 0,
            rows: [{ started_at: '2026-11-28T22:10:00+00:00', state: 'succeeded', attempt: 1, summary: { predictions: 2 } }],
          },
        })
      }
      return Promise.resolve(tasks)
    })
    renderTasks()

    expect(await screen.findByRole('link', { name: 'discovery' })).toHaveAttribute('href', '/admin/tasks/discovery')
    expect(screen.getByRole('link', { name: 'discovery_candidates' })).toHaveAttribute('href', '/admin/alpha-engine#discovery')
    expect(screen.getByRole('link', { name: 'price_bars' })).toHaveAttribute('href', '/admin/alpha-engine#market')
    expect(screen.getByText('research_publications')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'research_publications' })).not.toBeInTheDocument()
    expect(screen.getAllByText('not reported').length).toBeGreaterThan(0)
    expect(screen.getByText('inactive')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /run|enable|start/i })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('link', { name: 'discovery' }))
    expect(await screen.findByText('research_runs')).toBeInTheDocument()
    expect(screen.getByText('succeeded')).toBeInTheDocument()
    fireEvent.click(screen.getByText('succeeded'))
    expect(screen.getByText(/"predictions": 2/)).toBeInTheDocument()
  })

  it('shows an enable control only for a controllable research task', async () => {
    get.mockResolvedValue({
      tasks: [{
        id: 'daily_pipeline',
        task: 'daily_pipeline',
        schedule: 'daily after 21:00 UTC',
        last_run: null,
        last_result: null,
        total_runs: null,
        dataset_status: 'inactive',
        enabled: false,
        controllable: true,
        results: [],
      }],
    })
    render(
      <MemoryRouter initialEntries={['/admin/tasks']}><Routes><Route path="/admin/tasks" element={<TasksPage />} /></Routes></MemoryRouter>
    )
    post.mockReturnValue(new Promise(() => {}))
    fireEvent.click(await screen.findByRole('button', { name: 'Enable' }))
    expect(post).toHaveBeenCalledWith('/alpha-engine/console/tasks/daily_pipeline', { enabled: true })
  })
})
