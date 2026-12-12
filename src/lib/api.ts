// API client supporting both https://jc-lib.github.io/jee (cross-origin to Cloudflare Pages)
// and direct Cloudflare Pages same-origin hosting, with in-memory Bearer token auth.

function normalizeApiBase(raw: string): string {
  const trimmed = (raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

const API_BASE = normalizeApiBase(import.meta.env.VITE_API_BASE_URL || '');

let studentToken: string | null = null;
let adminToken: string | null = null;

export function setStudentToken(token: string | null) {
  studentToken = token;
}

export function setAdminToken(token: string | null) {
  adminToken = token;
}

export function getApiUrl(path: string): string {
  const clean = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE}${clean}`;
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    auth?: 'none' | 'student' | 'admin';
  } = {}
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (options.auth === 'student' && studentToken) {
    headers.Authorization = `Bearer ${studentToken}`;
  } else if (options.auth === 'admin' && adminToken) {
    headers.Authorization = `Bearer ${adminToken}`;
  }

  const maxAttempts = method === 'GET' ? 2 : 1;
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const res = await fetch(getApiUrl(path), {
      method,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });

    const payload = (await res.json().catch(() => ({}))) as { error?: string } & T;
    if (res.ok) {
      return payload;
    }

    lastError = new Error(payload.error || `Request failed (${res.status})`);
    if (attempt < maxAttempts && res.status >= 500) {
      await new Promise((r) => setTimeout(r, 1500));
      continue;
    }
    throw lastError;
  }

  throw lastError || new Error('Request failed');
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds || 0));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hrs > 0) {
    return `${hrs}h ${String(remMins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
  }
  return `${String(remMins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
}

export function resolveOptionImageUrl(optText: string, cloudinaryCloudName: string): string | null {
  const txt = (optText || '').trim();
  const match = txt.match(/^\[Image:\s*(.+?)\]$/);
  if (!match) return null;
  const ref = match[1].trim();
  if (/^https?:\/\//i.test(ref)) return ref;
  if (!cloudinaryCloudName) return null;
  const base = ref.split(/[\\/]/).pop() || ref;
  const stem = base.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9._-]/g, '_');
  return `https://res.cloudinary.com/${cloudinaryCloudName}/image/upload/jee_option_images/${stem}`;
}
