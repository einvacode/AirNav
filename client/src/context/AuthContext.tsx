import React, { createContext, useContext, useEffect, useState } from 'react';
import { api, getToken, setToken } from '../lib/api';
import type { AppSettings, User } from '../types';

interface AuthContextValue {
  user: User | null;
  settings: AppSettings;
  loading: boolean;
  canEdit: boolean;
  isAdmin: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => void;
  refreshMe: () => Promise<void>;
  setSettings: React.Dispatch<React.SetStateAction<AppSettings>>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [settings, setSettings] = useState<AppSettings>({
    org_name: 'Perum LPPNPI (AirNav Indonesia)',
    branch_name: 'Divisi Teknik CNS-ATM',
    branch_code: '',
  });
  const [loading, setLoading] = useState(true);

  const refreshMe = async () => {
    // Always fetch public company profile/logo so Login screen shows it too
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
      setLoading(false);
      return;
    }
    try {
      const data = await api.get<{ user: User; settings: AppSettings }>('/auth/me');
      setUser(data.user);
      if (data.settings) setSettings(data.settings);
    } catch {
      setToken(null);
      setUser(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refreshMe();
    const onUnauth = () => setUser(null);
    window.addEventListener('sipal:unauthorized', onUnauth);
    return () => window.removeEventListener('sipal:unauthorized', onUnauth);
  }, []);

  const login = async (username: string, password: string) => {
    const res = await api.post<{ token: string; user: User }>('/auth/login', { username, password });
    setToken(res.token);
    setUser(res.user);
    await refreshMe();
  };

  const logout = () => {
    setToken(null);
    setUser(null);
  };

  const isAdmin = user?.role === 'admin';
  const canEdit = user?.role === 'admin' || user?.role === 'technician';

  return (
    <AuthContext.Provider value={{ user, settings, loading, canEdit, isAdmin, login, logout, refreshMe, setSettings }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
