import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import TasksPage from '../TasksPage'
import TaskHistory from '../TaskHistory'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))

vi.mock('../../../api/client', () => ({ get: vi.fn() }))

import { get } from '../../../api/client'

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
  ],
}

function renderTasks() {
  return render(
    <MemoryRouter initialEntries={['/tasks']}>
      <Routes>
        <Route path="/tasks" element={<TasksPage />} />
        <Route path="/tasks/:taskId" element={<TaskHistory />} />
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

    expect(await screen.findByRole('link', { name: 'discovery' })).toHaveAttribute('href', '/tasks/discovery')
    expect(screen.getByRole('link', { name: 'discovery_candidates' })).toHaveAttribute('href', '/alpha-engine#discovery')
    expect(screen.getByRole('link', { name: 'price_bars' })).toHaveAttribute('href', '/alpha-engine#market')
    expect(screen.getAllByText('not reported').length).toBeGreaterThan(0)
    expect(screen.getByText('inactive')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /run|enable|start/i })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('link', { name: 'discovery' }))
    expect(await screen.findByText('research_runs')).toBeInTheDocument()
    expect(screen.getByText('succeeded')).toBeInTheDocument()
    fireEvent.click(screen.getByText('succeeded'))
    expect(screen.getByText(/"predictions": 2/)).toBeInTheDocument()
  })
})
