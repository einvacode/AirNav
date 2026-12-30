import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { Layout } from './components/Layout';
import { LoginPage } from './pages/LoginPage';

const DashboardPage = lazy(() => import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const EquipmentListPage = lazy(() => import('./pages/EquipmentListPage').then((m) => ({ default: m.EquipmentListPage })));
const EquipmentDetailPage = lazy(() => import('./pages/EquipmentDetailPage').then((m) => ({ default: m.EquipmentDetailPage })));
const OperationsPage = lazy(() => import('./pages/OperationsPage').then((m) => ({ default: m.OperationsPage })));
const LogisticsOpsPage = lazy(() => import('./pages/LogisticsOpsPage').then((m) => ({ default: m.LogisticsOpsPage })));
const MaintenancePage = lazy(() => import('./pages/MaintenancePage').then((m) => ({ default: m.MaintenancePage })));
const PartsPage = lazy(() => import('./pages/PartsPage').then((m) => ({ default: m.PartsPage })));
const SchedulesPage = lazy(() => import('./pages/SchedulesPage').then((m) => ({ default: m.SchedulesPage })));
const TestToolsPage = lazy(() => import('./pages/TestToolsPage').then((m) => ({ default: m.TestToolsPage })));
const QrLabelsPage = lazy(() => import('./pages/QrLabelsPage').then((m) => ({ default: m.QrLabelsPage })));
const ReportsPage = lazy(() => import('./pages/ReportsPage').then((m) => ({ default: m.ReportsPage })));
const BranchesPage = lazy(() => import('./pages/BranchesPage').then((m) => ({ default: m.BranchesPage })));
const BackupSyncPage = lazy(() => import('./pages/BackupSyncPage').then((m) => ({ default: m.BackupSyncPage })));
const AuditAmoPage = lazy(() => import('./pages/AuditAmoPage').then((m) => ({ default: m.AuditAmoPage })));
const QaReliabilityPage = lazy(() => import('./pages/QaReliabilityPage').then((m) => ({ default: m.QaReliabilityPage })));
const UsersSettingsPage = lazy(() => import('./pages/UsersSettingsPage').then((m) => ({ default: m.UsersSettingsPage })));

function PageLoader() {
  return (
    <div className="flex h-64 items-center justify-center text-xs font-medium text-slate-500">
      Memuat halaman...
    </div>
  );
}

function AppRoutes() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0B2545] text-sm font-semibold text-sky-200">
        Memuat SIPAL AirNav...
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  return (
    <Layout>
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/equipment" element={<EquipmentListPage />} />
          <Route path="/equipment/:id" element={<EquipmentDetailPage />} />
          <Route path="/operations" element={<OperationsPage />} />
          <Route path="/logistics" element={<LogisticsOpsPage />} />
          <Route path="/maintenance" element={<MaintenancePage />} />
          <Route path="/parts" element={<PartsPage />} />
          <Route path="/schedules" element={<SchedulesPage />} />
          <Route path="/tools" element={<TestToolsPage />} />
          <Route path="/qr-labels" element={<QrLabelsPage />} />
          <Route path="/reports" element={<ReportsPage />} />
          <Route path="/branches" element={<BranchesPage />} />
          <Route path="/audit" element={<AuditAmoPage />} />
          <Route path="/qa-amo" element={<QaReliabilityPage />} />
          <Route path="/backup" element={<BackupSyncPage />} />
          <Route path="/settings" element={<UsersSettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </Layout>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}
