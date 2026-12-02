import { Suspense, lazy } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import PageSkeleton from '../../components/PageSkeleton'
import AdminLayout from './AdminLayout'
import AdminOverviewPage from './pages/AdminOverviewPage'
import AdminUsersPage from './pages/AdminUsersPage'
import AdminTradingPage from './pages/AdminTradingPage'
import AdminFleetPage from './pages/AdminFleetPage'
import AdminAiDataPage from './pages/AdminAiDataPage'
import AdminSystemPage from './pages/AdminSystemPage'
import TasksPage from '../tasks/TasksPage'
import TaskHistory from '../tasks/TaskHistory'
import '../../styles/admin.css'

const AlphaEngineConsole = lazy(() => import('../alphaEngine/AlphaEnginePage'))

export default function AdminDashboard() {
  return (
    <Routes>
      <Route element={<AdminLayout />}>
        <Route index element={<AdminOverviewPage />} />
        <Route path="users" element={<AdminUsersPage />} />
        <Route path="users/:userId" element={<AdminUsersPage />} />
        <Route path="trading" element={<AdminTradingPage />} />
        <Route path="fleet" element={<AdminFleetPage />} />
        <Route path="ai" element={<AdminAiDataPage />} />
        <Route path="tasks" element={<TasksPage />} />
        <Route path="tasks/:taskId" element={<TaskHistory />} />
        <Route path="system" element={<AdminSystemPage />} />
        <Route path="alpha-engine/*" element={<Suspense fallback={<PageSkeleton />}><AlphaEngineConsole /></Suspense>} />
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Route>
    </Routes>
  )
}
