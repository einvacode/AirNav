import React, { createContext, useContext, useEffect, useState } from 'react';
import { api, getActiveBranchHeader, getToken, setActiveBranchHeader, setToken } from '../lib/api';
import type { AppSettings, Branch, User } from '../types';

interface AuthContextValue {
  user: User | null;
  settings: AppSettings;
  branches: Branch[];
  activeBranchId: string;
  setActiveBranchId: (branchId: string) => void;
  refreshBranches: () => Promise<void>;
  loading: boolean;
  isHq: boolean;
  isHqAdmin: boolean;
  isBranchAdmin: boolean;
  isAdmin: boolean;
  canEdit: boolean;
  canManageUsers: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => void;
  refreshMe: () => Promise<void>;
  setSettings: React.Dispatch<React.SetStateAction<AppSettings>>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [activeBranchId, setActiveBranchState] = useState<string>(getActiveBranchHeader());
  const [settings, setSettings] = useState<AppSettings>({
    org_name: 'Perum LPPNPI (AirNav Indonesia)',
    branch_name: 'Divisi Teknik CNS-ATM',
    branch_code: '',
  });
  const [loading, setLoading] = useState(true);

  const setActiveBranchId = (branchId: string) => {
    const val = branchId || 'ALL';
    setActiveBranchHeader(val);
    setActiveBranchState(val);
  };

  const refreshBranches = async () => {
    if (!getToken()) return;
    try {
      const list = await api.get<Branch[]>('/branches');
      setBranches(list);
    } catch {
      setBranches([]);
    }
  };

  const refreshMe = async () => {
    api
      .get<AppSettings>('/auth/public-profile')
      .then((pub) => {
        if (pub && Object.keys(pub).length > 0) {
          setSettings((prev) => ({ ...prev, ...pub }));
        }
      })
      .catch(() => {});

    const token = getToken();
    if (!token) {
      setUser(null);
      setBranches([]);
      setLoading(false);
      return;
    }
    try {
      const data = await api.get<{ user: User; settings: AppSettings }>('/auth/me');
      setUser(data.user);
      if (data.settings) setSettings(data.settings);

      // Branch users are strictly locked to their own branch
      if (!data.user.is_hq && data.user.branch_id) {
        setActiveBranchId(String(data.user.branch_id));
      }
      await refreshBranches();
    } catch {
      setToken(null);
      setUser(null);
      setBranches([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refreshMe();
    const onUnauth = () => {
      setUser(null);
      setBranches([]);
    };
    window.addEventListener('sipal:unauthorized', onUnauth);
    return () => window.removeEventListener('sipal:unauthorized', onUnauth);
  }, []);

  const login = async (username: string, password: string) => {
    const res = await api.post<{ token: string; user: User }>('/auth/login', { username, password });
    setToken(res.token);
    if (res.user.is_hq) {
      setActiveBranchId('ALL');
    } else if (res.user.branch_id) {
      setActiveBranchId(String(res.user.branch_id));
    }
    setUser(res.user);
    await refreshMe();
  };

  const logout = () => {
    setToken(null);
    setUser(null);
    setBranches([]);
    setActiveBranchId('ALL');
  };

  const isHq = user?.role === 'hq_admin' || user?.role === 'hq_viewer';
  const isHqAdmin = user?.role === 'hq_admin';
  const isBranchAdmin = user?.role === 'branch_admin';
  const isAdmin = isHqAdmin || isBranchAdmin;
  const canEdit = user?.role === 'hq_admin' || user?.role === 'branch_admin' || user?.role === 'technician';
  const canManageUsers = isHqAdmin || isBranchAdmin;

  return (
    <AuthContext.Provider
      value={{
        user,
        settings,
        branches,
        activeBranchId,
        setActiveBranchId,
        refreshBranches,
        loading,
        isHq,
        isHqAdmin,
        isBranchAdmin,
        isAdmin,
        canEdit,
        canManageUsers,
        login,
        logout,
        refreshMe,
        setSettings,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
