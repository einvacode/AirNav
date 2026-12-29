import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { Layout } from './components/Layout';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { EquipmentListPage } from './pages/EquipmentListPage';
import { EquipmentDetailPage } from './pages/EquipmentDetailPage';
import { MaintenancePage } from './pages/MaintenancePage';
import { PartsPage } from './pages/PartsPage';
import { SchedulesPage } from './pages/SchedulesPage';
import { QrLabelsPage } from './pages/QrLabelsPage';
import { ReportsPage } from './pages/ReportsPage';
import { BackupSyncPage } from './pages/BackupSyncPage';
import { UsersSettingsPage } from './pages/UsersSettingsPage';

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
      <Routes>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/equipment" element={<EquipmentListPage />} />
        <Route path="/equipment/:id" element={<EquipmentDetailPage />} />
        <Route path="/maintenance" element={<MaintenancePage />} />
        <Route path="/parts" element={<PartsPage />} />
        <Route path="/schedules" element={<SchedulesPage />} />
        <Route path="/qr-labels" element={<QrLabelsPage />} />
        <Route path="/reports" element={<ReportsPage />} />
        <Route path="/backup" element={<BackupSyncPage />} />
        <Route path="/settings" element={<UsersSettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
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
