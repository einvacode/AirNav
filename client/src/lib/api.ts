const TOKEN_KEY = 'airnav_sipal_token';
const BRANCH_SCOPE_KEY = 'airnav_sipal_hq_branch';

let activeBranchHeader: string = localStorage.getItem(BRANCH_SCOPE_KEY) || 'ALL';

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export function getActiveBranchHeader(): string {
  return activeBranchHeader;
}

export function setActiveBranchHeader(branchId: string) {
  activeBranchHeader = branchId || 'ALL';
  localStorage.setItem(BRANCH_SCOPE_KEY, activeBranchHeader);
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string>),
  };

  if (!(options.body instanceof FormData)) {
    headers['Content-Type'] = headers['Content-Type'] || 'application/json';
  }
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  if (activeBranchHeader && activeBranchHeader !== 'ALL') {
    headers['X-Branch-Id'] = activeBranchHeader;
  }

  const res = await fetch(`/api${path}`, {
    ...options,
    headers,
  });

  if (res.status === 401 && !path.startsWith('/auth/login')) {
    setToken(null);
    window.dispatchEvent(new Event('sipal:unauthorized'));
  }

  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { error: text };
  }

  if (!res.ok) {
    throw new Error(data?.error || `Request gagal (${res.status})`);
  }

  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown) =>
    request<T>(path, {
      method: 'POST',
      body: body instanceof FormData ? body : JSON.stringify(body ?? {}),
    }),
  put: <T>(path: string, body?: unknown) =>
    request<T>(path, {
      method: 'PUT',
      body: JSON.stringify(body ?? {}),
    }),
  delete: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
};

export function downloadExcel(endpointPath: string, params?: Record<string, string>) {
  const token = getToken();
  const search = new URLSearchParams();
  if (token) search.set('token', token);
  if (activeBranchHeader && activeBranchHeader !== 'ALL') {
    search.set('branch_id', activeBranchHeader);
  }
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v && v !== 'ALL') search.set(k, v);
    }
  }
  const url = `/api${endpointPath}?${search.toString()}`;
  const a = document.createElement('a');
  a.href = url;
  a.download = '';
  document.body.appendChild(a);
  a.click();
  a.remove();
}
