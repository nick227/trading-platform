import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { AuthProvider } from './v2/auth.jsx'
import { ShellAuthProvider } from './shell/shellAuth.jsx'
import { useShellAuth } from './shell/shellAuthContext.js'
import { isEmailVerified, isOnboardingComplete } from './shell/authUtils.js'
import { useDocumentShellTheme } from './shell/useShellHelpers.js'
import { RequireVerified, RequireOnboarded, RequireAdmin } from './shell/RouteGuards.jsx'
import { HomePage } from './pages/HomePage.jsx'
import { TermsPage } from './pages/TermsPage.jsx'
import { PrivacyPage } from './pages/PrivacyPage.jsx'
import { SignupPage } from './pages/SignupPage.jsx'
import { LoginPage } from './pages/LoginPage.jsx'
import { VerifyEmailPage } from './pages/VerifyEmailPage.jsx'
import { ForgotPasswordPage } from './pages/ForgotPasswordPage.jsx'
import { ResetPasswordPage } from './pages/ResetPasswordPage.jsx'
import { OnboardingPage } from './pages/OnboardingPage.jsx'
import { WelcomePage } from './pages/WelcomePage.jsx'
import { SettingsAccountPage } from './pages/SettingsAccountPage.jsx'
import { SettingsBillingPage } from './pages/SettingsBillingPage.jsx'
import { SettingsConnectionsPage } from './pages/SettingsConnectionsPage.jsx'
import { SettingsAlertsPage } from './pages/SettingsAlertsPage.jsx'
import { DeskRoute } from './pages/DeskRoute.jsx'
import { SettingsRiskPage } from './pages/SettingsRiskPage.jsx'
import { SettingsDeskPage } from './pages/SettingsDeskPage.jsx'

// Rarely opened screens load on first visit instead of with every page.
const AdminPage = lazy(() => import('./pages/AdminPage.jsx').then((m) => ({ default: m.AdminPage })))
const MemberProfilePage = lazy(() => import('./pages/MemberProfilePage.jsx').then((m) => ({ default: m.MemberProfilePage })))
const loading = <p className="muted" style={{ padding: 24 }}>Loading…</p>
import { NotFoundPage } from './pages/NotFoundPage.jsx'

function RootLoading() {
  useDocumentShellTheme('light')
  return (
    <div className="cd-shell" data-theme="light">
      <div className="cd-auth-main">
        <p className="cd-muted cd-small tabular-nums">Loading…</p>
      </div>
    </div>
  )
}

function RootRoute() {
  const { user, loading } = useShellAuth()
  const location = useLocation()
  if (loading) return <RootLoading />
  if (!user) return <HomePage />
  if (!isEmailVerified(user)) return <Navigate to="/verify-email" replace />
  if (!isOnboardingComplete(user)) return <Navigate to="/onboarding" replace />
  // The desk lives at /schedule · /live · /news; a bare / (or an old /?view=… link) goes there with its params.
  return <Navigate to={`/schedule${location.search}${location.hash}`} replace />
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<RootRoute />} />

      {/* Public pages */}
      <Route path="/terms" element={<TermsPage />} />
      <Route path="/privacy" element={<PrivacyPage />} />
      {/* Old intro pages folded into the homepage */}
      {['/about', '/pricing', '/disclosures', '/methodology', '/status'].map((path) => (
        <Route key={path} path={path} element={<Navigate to="/" replace />} />
      ))}
      <Route path="/request-access" element={<Navigate to="/signup" replace />} />
      <Route path="/profiles/:handle" element={<Suspense fallback={loading}><MemberProfilePage /></Suspense>} />

      {/* Auth & onboarding */}
      <Route path="/signup" element={<SignupPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/verify-email" element={<VerifyEmailPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route
        path="/onboarding"
        element={
          <RequireVerified>
            <OnboardingPage />
          </RequireVerified>
        }
      />
      <Route
        path="/welcome"
        element={
          <RequireOnboarded>
            <WelcomePage />
          </RequireOnboarded>
        }
      />

      {/* Core v2 desk routes */}
      <Route
        path="/schedule"
        element={
          <RequireOnboarded>
            <DeskRoute />
          </RequireOnboarded>
        }
      />
      <Route
        path="/live"
        element={
          <RequireOnboarded>
            <DeskRoute />
          </RequireOnboarded>
        }
      />
      <Route
        path="/portfolio"
        element={
          <RequireOnboarded>
            <DeskRoute />
          </RequireOnboarded>
        }
      />
      <Route
        path="/explore"
        element={
          <RequireOnboarded>
            <DeskRoute />
          </RequireOnboarded>
        }
      />
      <Route
        path="/news"
        element={
          <RequireOnboarded>
            <DeskRoute />
          </RequireOnboarded>
        }
      />

      {/* Settings */}
      <Route path="/settings" element={<Navigate to="/settings/risk" replace />} />
      <Route
        path="/settings/risk"
        element={
          <RequireVerified>
            <SettingsRiskPage />
          </RequireVerified>
        }
      />
      <Route
        path="/settings/desk"
        element={
          <RequireVerified>
            <SettingsDeskPage />
          </RequireVerified>
        }
      />
      <Route
        path="/settings/account"
        element={
          <RequireVerified>
            <SettingsAccountPage />
          </RequireVerified>
        }
      />
      <Route
        path="/settings/billing"
        element={
          <RequireVerified>
            <SettingsBillingPage />
          </RequireVerified>
        }
      />
      <Route
        path="/settings/connections"
        element={
          <RequireVerified>
            <SettingsConnectionsPage />
          </RequireVerified>
        }
      />
      <Route
        path="/settings/alerts"
        element={
          <RequireVerified>
            <SettingsAlertsPage />
          </RequireVerified>
        }
      />

      {/* Admin */}
      <Route
        path="/admin"
        element={
          <RequireAdmin>
            <Suspense fallback={loading}><AdminPage /></Suspense>
          </RequireAdmin>
        }
      />

      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <ShellAuthProvider>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </ShellAuthProvider>
    </AuthProvider>
  )
}
