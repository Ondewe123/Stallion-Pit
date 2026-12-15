import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { AuthProvider, useAuth } from './contexts/AuthContext'
import { ThemeProvider } from './contexts/ThemeContext'
import { VehicleProvider } from './contexts/VehicleContext'
import Layout from './components/Layout'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import Fleet from './pages/Fleet'
import FuelLog from './pages/FuelLog'
import ServiceLog from './pages/ServiceLog'
import PartsLog from './pages/PartsLog'
import PartsStore, { partsStorePreview } from './pages/PartsStore'
import { scanPath } from './lib/partsStore/sample'
import ToBuy from './pages/ToBuy'
import Maintenance from './pages/Maintenance'
import Templates from './pages/Templates'
import WorkOrders from './pages/WorkOrders'
import Snags from './pages/Snags'
import KnownFaults from './pages/KnownFaults'
import Dtc from './pages/Dtc'
import Analysis from './pages/Analysis'
import Documents from './pages/Documents'
import Backup from './pages/Backup'
import Feedback from './pages/Feedback'
import Ipc from './pages/Ipc'
import RoutePlanner from './pages/RoutePlanner'
import Procedures from './pages/Procedures'
import ProcedureRun from './pages/ProcedureRun'
import Wiring from './pages/Wiring'

function PrivateRoute({ children }) {
  const location = useLocation()
  const { user, loading } = useAuth()
  if (loading) return <div className="loading-screen">Loading...</div>
  return user ? children : <Navigate to="/login" replace state={partsStorePreview && scanPath(location.pathname) ? { partsBox: location.pathname } : undefined} />
}

function AppRoutes() {
  const location = useLocation()
  const { user, loading } = useAuth()
  if (loading) return <div className="loading-screen">Loading...</div>

  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to={(partsStorePreview && scanPath(location.state?.partsBox)) || "/"} replace /> : <Login />} />
      <Route
        path="/"
        element={
          <PrivateRoute>
            <VehicleProvider>
              <Layout />
            </VehicleProvider>
          </PrivateRoute>
        }
      >
        <Route index element={<Dashboard />} />
        <Route path="fleet" element={<Fleet />} />
        <Route path="fuel" element={<FuelLog />} />
        <Route path="service" element={<ServiceLog />} />
        <Route path="parts" element={<PartsLog />} />
        {partsStorePreview && <Route path="parts-store/:boxId?" element={<PartsStore />} />}
        <Route path="to-buy" element={<ToBuy />} />
        <Route path="ipc" element={<Ipc />} />
        <Route path="maintenance" element={<Maintenance />} />
        <Route path="templates" element={<Templates />} />
        <Route path="work-orders" element={<WorkOrders />} />
        <Route path="snags" element={<Snags />} />
        <Route path="dtc" element={<Dtc />} />
        <Route path="known-faults" element={<KnownFaults />} />
        <Route path="analysis" element={<Analysis />} />
        <Route path="documents" element={<Documents />} />
        <Route path="backup" element={<Backup />} />
        <Route path="feedback" element={<Feedback />} />
        <Route path="routes" element={<RoutePlanner />} />
        <Route path="procedures" element={<Procedures />} />
        <Route path="procedures/run/:runId" element={<ProcedureRun />} />
        <Route path="wiring" element={<Wiring />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ThemeProvider>
          <AppRoutes />
        </ThemeProvider>
      </AuthProvider>
    </BrowserRouter>
  )
}
