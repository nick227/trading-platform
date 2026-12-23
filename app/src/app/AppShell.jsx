import { lazy, Suspense, useEffect } from 'react'
import { Navigate, Outlet, Route, Routes, useLocation, useParams } from 'react-router-dom'
import Nav from '../components/Nav'
import Welcome from '../features/home/Welcome'
import LegacyStocksRedirect from './LegacyStocksRedirect'
import LegacyBotsRedirect from './LegacyBotsRedirect'
import PageSkeleton from '../components/PageSkeleton'
import AdminRoute from '../features/admin/AdminRoute'
import { DEFAULT_DESTINATION, authPath, locationPath, safeDestination } from './authDestination'
import { useAuth } from './AuthProvider'
import { KeepQueryRedirect, LegacyProfileBotRedirect } from './LegacyRedirects'
import pageTitleService from '../services/pageTitleService'
import { canonicalHandle, LEGACY_PROFILE_HANDLES, profilePath } from '../features/community/paths'

// Every page but Home loads on first visit (the navigation preloads its destinations; see routePreload.js).
const AlgorithmBuilder = lazy(() => import('../features/bots/builder/AlgorithmBuilder'))
const Asset = lazy(() => import('../features/Asset'))
const AssetsIndex = lazy(() => import('../features/AssetsIndex'))
const TransactionPage = lazy(() => import('../features/trade/TransactionPage'))
const BotDashboard = lazy(() => import('../features/bots/detail/BotDashboard'))
const AccountPage = lazy(() => import('../features/account/AccountPage'))
const DeskPage = lazy(() => import('../features/sessionDesk/DeskPage'))
const ProgramsPage = lazy(() => import('../features/account/ProgramsPage'))
const ListsPage = lazy(() => import('../features/account/ListsPage'))
const Auth = lazy(() => import('../features/Auth'))
const PortfolioPage = lazy(() => import('../features/home/PortfolioPage'))
const StockTraderDashboard = lazy(() => import('../features/ai/StockTraderDashboard'))
const AnalystsPaperTradingPage = lazy(() => import('../features/ai/StockTraderDashboard').then(m => ({ default: m.AnalystsPaperTradingPage })))
const ResearchPartnerWorkspace = lazy(() => import('../features/researchPartner/ResearchPartnerWorkspace'))
const OwnedAgentPage = lazy(() => import('../features/researchPartner/OwnedAgentPage'))
const AccuracyPage = lazy(() => import('../features/research/AccuracyPage'))
const PublicationPage = lazy(() => import('../features/research/PublicationPage'))
const StrategyDetail = lazy(() => import('../features/strategies/StrategyDetail'))
const AdminDashboard = lazy(() => import('../features/admin/AdminDashboard'))
const AlphaEngineLayout = lazy(() => import('../features/alphaEnginePublic/AlphaEngineLayout'))
const AlphaEngineIndex = lazy(() => import('../features/alphaEnginePublic/IndexTab'))
const AlphaEngineOverview = lazy(() => import('../features/alphaEnginePublic/OverviewTab'))
const AlphaEngineLibrary = lazy(() => import('../features/alphaEnginePublic/LibraryTab'))
const AlphaEngineExperiments = lazy(() => import('../features/alphaEnginePublic/ExperimentsPipelineTab'))
const AlphaEngineRecordDetail = lazy(() => import('../features/alphaEnginePublic/ExperimentDetailPage'))
const AlphaEngineSynthesis = lazy(() => import('../features/alphaEnginePublic/SynthesisPage'))
const AlphaEngineStockDossier = lazy(() => import('../features/alphaEnginePublic/StockDossierPage'))
const AlphaEngineGraph = lazy(() => import('../features/alphaEnginePublic/KnowledgeGraphTab'))
const AlphaEngineAnalogs = lazy(() => import('../features/alphaEnginePublic/AnalogsTab'))
const AlphaEngineHorizons = lazy(() => import('../features/alphaEnginePublic/HorizonsTab'))
const AlphaEngineMarkets = lazy(() => import('../features/alphaEnginePublic/MarketsTab'))
const AlphaEngineFundamentals = lazy(() => import('../features/alphaEnginePublic/FundamentalsTab'))
const AlphaEngineMacro = lazy(() => import('../features/alphaEnginePublic/MacroTab'))
const AlphaEngineEvaluation = lazy(() => import('../features/alphaEnginePublic/EvaluationTab'))
const AlphaEngineAccuracy = lazy(() => import('../features/alphaEnginePublic/AccuracyTab'))
const AlphaEngineEvidence = lazy(() => import('../features/alphaEnginePublic/EvidenceTab'))
const AlphaEngineJobs = lazy(() => import('../features/alphaEnginePublic/JobsTab'))
const AlphaEngineFindings = lazy(() => import('../features/alphaEnginePublic/FindingsTab'))
const AlphaEnginePotions = lazy(() => import('../features/alphaEnginePublic/PotionsTab'))
const ProfilesDirectoryPage = lazy(() => import('../features/community/ProfilesDirectoryPage'))
const PublicProfilePage = lazy(() => import('../features/community/PublicProfilePage'))
const ProfileStudioPage = lazy(() => import('../features/community/ProfileStudioPage'))
const CreateAgentPage = lazy(() => import('../features/community/CreateAgentPage'))
const BuyListPage = lazy(() => import('../features/community/BuyListPage'))
const PublishedListPage = lazy(() => import('../features/community/PublishedListPage'))
const SchedulePage = lazy(() => import('../features/community/SchedulePage'))

function ProfileGate() {
  const { handle } = useParams()
  const location = useLocation()
  const next = canonicalHandle(handle)
  if (next !== String(handle || '').toLowerCase()) {
    // Keep the rest of the path (e.g. a bot) when a retired handle is renamed.
    const rest = location.pathname.split('/').slice(3).join('/')
    return <Navigate to={`${profilePath(next)}${rest ? `/${rest}` : ''}${location.search}`} replace />
  }
  return <PublicProfilePage />
}

function LegacyTaskRedirect() {
  const { taskId } = useParams()
  return <Navigate to={`/admin/tasks/${encodeURIComponent(taskId)}`} replace />
}

/** Signed-in visitors skip the auth page: on to their intended destination, else Portfolio. */
function AuthScreen() {
  const { user } = useAuth()
  const location = useLocation()
  if (!user) return <Auth />
  const next = safeDestination(new URLSearchParams(location.search).get('next'))
  return <Navigate to={next ?? DEFAULT_DESTINATION} replace />
}

function FeaturedRedirect() {
  const { templateId } = useParams()
  return <Navigate to={`/strategies/${encodeURIComponent(templateId)}`} replace />
}

function BotHistoryRedirect() {
  const { botId } = useParams()
  return <Navigate to={`/bots/${encodeURIComponent(botId)}`} replace />
}

/** "/" — public explanatory homepage for both guests and signed-in visitors. */
function HomeRoute() {
  return <Welcome />
}

function CommunityCatalogRedirect() {
  const location = useLocation()
  return <Navigate to={`/profiles${location.search}`} replace />
}

/** Sends signed-out visitors to /auth, remembering the page they asked for. */
function Protected({ children }) {
  const { user, sessionLoading } = useAuth()
  const location = useLocation()
  if (sessionLoading) return <PageSkeleton />
  return user ? children : <Navigate to={authPath(locationPath(location))} replace />
}

function AppLayout() {
  const location = useLocation()

  useEffect(() => {
    const routeNameMap = {
      '/': 'Home',
      '/dashboard': 'Dashboard',
      '/portfolio': 'Portfolio',
      '/assets': 'Stocks',
      '/bots/new': 'New bot',
      '/strategies': 'Strategies',
      '/analysts': 'Analysts',
      '/analysts/paper-trading': 'Paper trading',
      '/orders': 'Orders',
      '/history': 'Trade History',
      '/profile': 'Account',
      '/profile/public': 'Your profile',
      '/profiles': 'Community',
      '/buy-lists': 'List',
      '/lists': 'List',
      '/research-partners/new': 'New Research Partner',
      '/research': 'Research',
      '/research-partners': 'Research Partner',
      '/opportunities': 'Stocks',
      '/ops': 'Operations',
      '/alpha-engine': 'Alpha Engine',
      '/admin/alpha-engine': 'Admin — Engine console',
      '/admin': 'Admin — Today',
      '/admin/users': 'Admin — Customers',
      '/admin/trading': 'Admin — Orders',
      '/admin/fleet': 'Admin — Fleet',
      '/admin/ai': 'Admin — Paper bot',
      '/admin/tasks': 'Admin — Tasks',
      '/admin/system': 'Admin — Halt',
      '/auth': 'Authentication',
      '/login': 'Login',
      '/register': 'Register',
    }

    const fallbackPage = location.pathname
      .split('/')
      .filter(Boolean)
      .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
      .join(' ')

    const pageName = routeNameMap[location.pathname] ||
      (location.pathname.startsWith('/alpha-engine') ? 'Alpha Engine' :
       location.pathname.startsWith('/admin/tasks/') ? 'Admin — Task history' :
       location.pathname.includes('/lists/') ? 'List' :
       location.pathname.startsWith('/u/') ? 'Public Profile' :
       location.pathname.startsWith('/strategies/') ? 'Community' :
       location.pathname.startsWith('/assets/') ? 'Stock Overview' :
       location.pathname.startsWith('/bots/') ? 'Bot Details' : fallbackPage) || 'Portfolio'
    pageTitleService.setTitle(pageName)
  }, [location.pathname])

  return (
    <div className="frame">
      <Nav />
      {/* The default boundary for lazy pages; nested routes may set their own. */}
      <Suspense fallback={<PageSkeleton />}>
        <Outlet />
      </Suspense>
    </div>
  )
}

/** The engine console moved under /admin; old deep links keep working for admins. */
function LegacyEngineConsoleRedirect() {
  const location = useLocation()
  return <Navigate to={`/admin${location.pathname}${location.search}`} replace />
}

export function AppShell() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route path="/" element={<HomeRoute />} />
        <Route path="/research" element={<Navigate to="/analysts" replace />} />
        <Route path="/research/calendar" element={<Navigate to="/analysts" replace />} />
        <Route path="/research/accuracy" element={<Protected><Suspense fallback={<PageSkeleton />}><AccuracyPage /></Suspense></Protected>} />
        <Route path="/research/:id/:slug?" element={<Protected><Suspense fallback={<PageSkeleton />}><PublicationPage /></Suspense></Protected>} />
        <Route path="/alpha-engine" element={<Protected><Suspense fallback={<PageSkeleton />}><AlphaEngineLayout /></Suspense></Protected>}>
          <Route index element={<Suspense fallback={null}><AlphaEngineIndex /></Suspense>} />
          <Route path="overview" element={<Suspense fallback={null}><AlphaEngineOverview /></Suspense>} />
          <Route path="library" element={<Suspense fallback={null}><AlphaEngineLibrary /></Suspense>} />
          <Route path="experiments" element={<Suspense fallback={null}><AlphaEngineExperiments /></Suspense>} />
          <Route path="experiments/:id" element={<Suspense fallback={null}><AlphaEngineRecordDetail /></Suspense>} />
          <Route path="records/:id" element={<Suspense fallback={null}><AlphaEngineRecordDetail /></Suspense>} />
          <Route path="syntheses/:id" element={<Suspense fallback={null}><AlphaEngineSynthesis /></Suspense>} />
          <Route path="stocks/:ticker" element={<Suspense fallback={null}><AlphaEngineStockDossier /></Suspense>} />
          <Route path="graph" element={<Suspense fallback={null}><AlphaEngineGraph /></Suspense>} />
          <Route path="analogs" element={<Suspense fallback={null}><AlphaEngineAnalogs /></Suspense>} />
          <Route path="horizons" element={<Suspense fallback={null}><AlphaEngineHorizons /></Suspense>} />
          <Route path="markets" element={<Suspense fallback={null}><AlphaEngineMarkets /></Suspense>} />
          <Route path="fundamentals" element={<Suspense fallback={null}><AlphaEngineFundamentals /></Suspense>} />
          <Route path="macro" element={<Suspense fallback={null}><AlphaEngineMacro /></Suspense>} />
          <Route path="evaluation" element={<Suspense fallback={null}><AlphaEngineEvaluation /></Suspense>} />
          <Route path="laboratory" element={<Navigate to="/alpha-engine" replace />} />
          <Route path="jobs" element={<AdminRoute><Suspense fallback={null}><AlphaEngineJobs /></Suspense></AdminRoute>} />
          <Route path="findings" element={<AdminRoute><Suspense fallback={null}><AlphaEngineFindings /></Suspense></AdminRoute>} />
          <Route path="potions" element={<Suspense fallback={null}><AlphaEnginePotions /></Suspense>} />
          <Route path="accuracy" element={<Suspense fallback={null}><AlphaEngineAccuracy /></Suspense>} />
          <Route path="evidence" element={<Suspense fallback={null}><AlphaEngineEvidence /></Suspense>} />
          <Route path="research" element={<Navigate to="/alpha-engine/potions" replace />} />
          <Route path="admin" element={<Navigate to="/alpha-engine/jobs" replace />} />
          <Route path="lookup" element={<Navigate to="/assets" replace />} />
          <Route path="my-stocks" element={<Navigate to="/portfolio" replace />} />
          <Route path="*" element={<LegacyEngineConsoleRedirect />} />
        </Route>
        <Route path="/tasks" element={<Navigate to="/admin/tasks" replace />} />
        <Route path="/tasks/:taskId" element={<LegacyTaskRedirect />} />
        <Route path="/my-agents" element={<Navigate to="/research-partners/new" replace />} />
        <Route path="/agents/new" element={<KeepQueryRedirect to="/research-partners/new" />} />
        <Route path="/research-partners/new" element={<Protected><Suspense fallback={<PageSkeleton />}><CreateAgentPage /></Suspense></Protected>} />
        <Route path="/research-partners/:id" element={<Protected><Suspense fallback={<PageSkeleton />}><OwnedAgentPage /></Suspense></Protected>} />
        <Route path="/research-partners" element={<Protected><Suspense fallback={<PageSkeleton />}><ResearchPartnerWorkspace /></Suspense></Protected>} />
        <Route path="/opportunities" element={<LegacyStocksRedirect />} />
        <Route path="/dashboard" element={<Protected><Suspense fallback={<PageSkeleton />}><DeskPage /></Suspense></Protected>} />
        <Route path="/portfolio" element={<Protected><Suspense fallback={<PageSkeleton />}><PortfolioPage /></Suspense></Protected>} />
        <Route path="/assets" element={<Protected><AssetsIndex /></Protected>} />
        <Route path="/assets/:ticker" element={<Protected><Asset /></Protected>} />
        <Route path="/trade/:ticker" element={<Protected><TransactionPage /></Protected>} />
        <Route path="/bots" element={<LegacyBotsRedirect />} />
        {/* Canonical Algorithm Builder for creation and editing */}
        <Route path="/bots/new" element={<Protected><AlgorithmBuilder /></Protected>} />
        <Route path="/bots/:botId/edit" element={<Protected><AlgorithmBuilder /></Protected>} />
        <Route path="/bots/:id/edit" element={<Protected><AlgorithmBuilder /></Protected>} />
        <Route path="/bots/create" element={<Navigate to="/bots/new" replace />} />
        <Route path="/bots/create/rule-based" element={<Navigate to="/bots/new" replace />} />
        <Route path="/bots/create/strategy-based" element={<Navigate to="/bots/new" replace />} />
        <Route path="/bots/confirm" element={<Navigate to="/bots/new" replace />} />
        <Route path="/bots/:botId" element={<Protected><BotDashboard /></Protected>} />
        {/* Former mock-data history page; the bot page timeline replaces it. */}
        <Route path="/bots/:botId/history" element={<BotHistoryRedirect />} />
        <Route path="/strategies/:templateId/history" element={<FeaturedRedirect />} />
        {/* Flagship paper-trading evidence & intelligence (signed-in only). */}
        <Route path="/analysts" element={<Protected><Suspense fallback={<PageSkeleton />}><StockTraderDashboard /></Suspense></Protected>} />
        <Route path="/analysts/paper-trading" element={<Protected><Suspense fallback={<PageSkeleton />}><AnalystsPaperTradingPage /></Suspense></Protected>} />
        <Route path="/ai-stock-trader" element={<KeepQueryRedirect to="/analysts" />} />
        {/* Platform strategy evidence (signed-in only). */}
        <Route path="/strategies" element={<CommunityCatalogRedirect />} />
        <Route path="/strategies/:templateId" element={<Protected><Suspense fallback={<PageSkeleton />}><StrategyDetail /></Suspense></Protected>} />
        {/* Unified community member, platform personality, and showcased AI agent profiles (signed-in only). */}
        <Route path="/profiles" element={<Protected><Suspense fallback={<PageSkeleton />}><ProfilesDirectoryPage /></Suspense></Protected>} />
        <Route path="/lists/:id" element={<Protected><Suspense fallback={<PageSkeleton />}><PublishedListPage /></Suspense></Protected>} />
        {Object.entries(LEGACY_PROFILE_HANDLES).map(([from, to]) => (
          <Route key={from} path={`/${from}`} element={<Navigate to={profilePath(to)} replace />} />
        ))}
        <Route path="/buy-lists/new" element={<Protected><Suspense fallback={<PageSkeleton />}><BuyListPage /></Suspense></Protected>} />
        <Route path="/buy-lists/:id" element={<Protected><Suspense fallback={<PageSkeleton />}><BuyListPage /></Suspense></Protected>} />
        <Route path="/u/:handle/lists/:listSlug" element={<Protected><Suspense fallback={<PageSkeleton />}><PublishedListPage /></Suspense></Protected>} />
        <Route path="/u/:handle/bots/:botSlug" element={<Protected><Suspense fallback={<PageSkeleton />}><ProfileGate /></Suspense></Protected>} />
        <Route path="/u/:handle/programs/:botSlug" element={<LegacyProfileBotRedirect />} />
        <Route path="/u/:handle" element={<Protected><Suspense fallback={<PageSkeleton />}><ProfileGate /></Suspense></Protected>} />
        <Route path="/schedule" element={<Protected><Suspense fallback={<PageSkeleton />}><SchedulePage /></Suspense></Protected>} />
        <Route path="/templates" element={<Navigate to="/bots/new" replace />} />
        <Route path="/templates/:templateSlug" element={<Navigate to="/bots/new" replace />} />
        <Route path="/orders" element={<Navigate to="/portfolio#activity" replace />} />
        <Route path="/history" element={<Navigate to="/portfolio#activity" replace />} />
        <Route path="/orders/confirm" element={<Navigate to="/portfolio#activity" replace />} />
        <Route path="/profile" element={<Protected><AccountPage /></Protected>} />
        <Route path="/session-desk" element={<Navigate to="/dashboard" replace />} />
        <Route path="/profile/bots" element={<Protected><ProgramsPage /></Protected>} />
        <Route path="/profile/programs" element={<Navigate to="/profile/bots" replace />} />
        <Route path="/profile/lists" element={<Protected><ListsPage /></Protected>} />
        <Route path="/profile/public" element={<Protected><Suspense fallback={<PageSkeleton />}><ProfileStudioPage /></Suspense></Protected>} />
        <Route path="/profile/account" element={<Navigate to="/profile" replace />} />
        <Route path="/profile/broker" element={<Navigate to="/profile" replace />} />
        <Route
          path="/admin/*"
          element={
            <AdminRoute>
              <Suspense fallback={<PageSkeleton />}>
                <AdminDashboard />
              </Suspense>
            </AdminRoute>
          }
        />
        <Route path="/auth/reset" element={<AuthScreen />} />
        <Route path="/auth" element={<AuthScreen />} />
        <Route path="/login" element={<AuthScreen />} />
        <Route path="/register" element={<AuthScreen />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
