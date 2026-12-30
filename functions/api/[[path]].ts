import { GoogleGenAI } from '@google/genai';
import { neon } from '@neondatabase/serverless';

interface Env {
  DATABASE_URL: string;
  ADMIN_EMAIL: string;
  ADMIN_PASSWORD: string;
  SESSION_SECRET?: string;
  CLOUDINARY_CLOUD_NAME?: string;
  CLOUDINARY_API_KEY?: string;
  CLOUDINARY_API_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  GROQ_API_KEY?: string;
  GROQ_MODEL?: string;
  ALLOWED_ORIGINS?: string;
}

let explanationColumnReady = false;

async function ensureExplanationColumn(sql: ReturnType<typeof neon>): Promise<void> {
  if (explanationColumnReady) return;
  await sql`ALTER TABLE public.questions ADD COLUMN IF NOT EXISTS explanation text NOT NULL DEFAULT ''`;
  explanationColumnReady = true;
}

interface SessionPayload {
  role: 'student' | 'admin';
  sub: string;
  email: string;
  fullName?: string;
  exp: number;
}

const SUBJECTS = ['Physics', 'Chemistry', 'Mathematics'] as const;
const REMAINDER_PRIORITY = ['Physics', 'Chemistry', 'Mathematics'] as const;
const PBKDF2_ITERS = 100000;
const TOKEN_TTL_SEC = 60 * 60 * 12; // 12 hours

// ---------------------------------------------------------------------------
// CORS & Response Helpers (Strict Allowlist — Never Wildcard on Auth APIs)
// ---------------------------------------------------------------------------
function getCorsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get('Origin') || '';
  const reqOrigin = new URL(request.url).origin;
  const configured = (env.ALLOWED_ORIGINS || 'https://jc-lib.github.io')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const allowed =
    !origin ||
    origin === reqOrigin ||
    configured.includes(origin) ||
    origin === 'https://jc-lib.github.io' ||
    origin === 'http://localhost:3000' ||
    origin === 'http://localhost:5173' ||
    /^https:\/\/[a-z0-9-]+\.pages\.dev$/i.test(origin);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    Vary: 'Origin',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  };
  if (origin && allowed) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function jsonResponse(
  data: unknown,
  status: number,
  cors: Record<string, string>
): Response {
  return new Response(JSON.stringify(data), { status, headers: cors });
}

// ---------------------------------------------------------------------------
// Web Crypto Helpers (PBKDF2-SHA256, Constant-Time Compare, HMAC Tokens, SHA-1)
// ---------------------------------------------------------------------------
function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  const maxLen = Math.max(ab.length, bb.length);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (ab[i] || 0) ^ (bb[i] || 0);
  }
  return diff === 0;
}

async function derivePbkdf2Hex(
  secret: string,
  saltBytes: Uint8Array,
  iterations: number
): Promise<string> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: saltBytes.buffer as ArrayBuffer,
      iterations,
    },
    keyMaterial,
    256
  );
  return bytesToHex(new Uint8Array(bits));
}

async function hashSecret(secret: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const dk = await derivePbkdf2Hex(secret, salt, PBKDF2_ITERS);
  return `v2$${PBKDF2_ITERS}$${bytesToHex(salt)}$${dk}`;
}

async function verifySecret(secret: string, storedHash?: string | null): Promise<boolean> {
  if (!storedHash) return false;
  try {
    const parts = storedHash.split('$');
    if (parts.length === 4 && parts[0] === 'v2') {
      const iters = Math.min(100000, Math.max(10000, Number(parts[1]) || PBKDF2_ITERS));
      const saltBytes = hexToBytes(parts[2]);
      const expected = parts[3];
      const computed = await derivePbkdf2Hex(secret, saltBytes, iters);
      return timingSafeEqualStr(computed, expected);
    }
    if (parts.length === 2) {
      // Legacy format salt$hash (if migrated with <=100k iterations)
      const saltBytes = hexToBytes(parts[0]);
      const computed = await derivePbkdf2Hex(secret, saltBytes, PBKDF2_ITERS);
      return timingSafeEqualStr(computed, parts[1]);
    }
    return false;
  } catch {
    return false;
  }
}

function normalizeAnswer(ans: string): string {
  return (ans || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function toBase64Url(input: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < input.length; i++) {
    bin += String.fromCharCode(input[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Uint8Array {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + pad;
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function getSigningSecret(env: Env): string {
  const s = (env.SESSION_SECRET || '').trim();
  if (s.length >= 16) return s;
  throw new Error('SESSION_SECRET environment variable must be configured (min 16 chars).');
}

async function signToken(payload: Omit<SessionPayload, 'exp'>, env: Env): Promise<string> {
  const fullPayload: SessionPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_SEC,
  };
  const payloadBytes = new TextEncoder().encode(JSON.stringify(fullPayload));
  const payloadB64 = toBase64Url(payloadBytes);
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(getSigningSecret(env)),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payloadB64));
  return `${payloadB64}.${toBase64Url(new Uint8Array(sig))}`;
}

async function verifyToken(request: Request, env: Env): Promise<SessionPayload | null> {
  const auth = request.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  const [payloadB64, sigB64] = token.split('.');
  if (!payloadB64 || !sigB64) return null;
  try {
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(getSigningSecret(env)),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const sigBytes = fromBase64Url(sigB64);
    const valid = await crypto.subtle.verify(
      'HMAC',
      key,
      sigBytes.buffer as ArrayBuffer,
      new TextEncoder().encode(payloadB64)
    );
    if (!valid) return null;
    const decoded = JSON.parse(new TextDecoder().decode(fromBase64Url(payloadB64))) as SessionPayload;
    if (!decoded.exp || decoded.exp < Math.floor(Date.now() / 1000)) return null;
    return decoded;
  } catch {
    return null;
  }
}

async function sha1Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(input));
  return bytesToHex(new Uint8Array(digest));
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return bytesToHex(new Uint8Array(digest));
}

interface GoogleJwk {
  kid: string;
  kty: string;
  alg?: string;
  n: string;
  e: string;
}

interface GoogleIdPayload {
  aud?: string;
  iss?: string;
  exp?: number;
  sub?: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
}

let cachedGoogleJwks: { keys: GoogleJwk[]; fetchedAt: number } | null = null;

async function fetchGoogleJwks(): Promise<GoogleJwk[]> {
  if (cachedGoogleJwks && Date.now() - cachedGoogleJwks.fetchedAt < 1000 * 60 * 30) {
    return cachedGoogleJwks.keys;
  }
  const res = await fetch('https://www.googleapis.com/oauth2/v3/certs');
  if (!res.ok) throw new Error('Unable to load Google signing certificates.');
  const data = (await res.json()) as { keys?: GoogleJwk[] };
  const keys = Array.isArray(data.keys) ? data.keys : [];
  cachedGoogleJwks = { keys, fetchedAt: Date.now() };
  return keys;
}

async function verifyGoogleIdToken(
  idToken: string,
  expectedClientId: string
): Promise<{ email: string; name: string; sub: string } | null> {
  const segments = idToken.split('.');
  if (segments.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = segments;
  try {
    const header = JSON.parse(new TextDecoder().decode(fromBase64Url(headerB64))) as {
      alg?: string;
      kid?: string;
    };
    if (header.alg !== 'RS256' || !header.kid) return null;

    const keys = await fetchGoogleJwks();
    const jwk = keys.find((k) => k.kid === header.kid);
    if (!jwk) return null;

    const publicKey = await crypto.subtle.importKey(
      'jwk',
      { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );

    const sigBytes = fromBase64Url(sigB64);
    const dataBytes = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
    const ok = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      publicKey,
      sigBytes.buffer as ArrayBuffer,
      dataBytes
    );
    if (!ok) return null;

    const payload = JSON.parse(new TextDecoder().decode(fromBase64Url(payloadB64))) as GoogleIdPayload;
    const now = Math.floor(Date.now() / 1000);
    if (payload.aud !== expectedClientId) return null;
    if (payload.iss !== 'https://accounts.google.com' && payload.iss !== 'accounts.google.com') return null;
    if (!payload.exp || payload.exp <= now) return null;
    if (payload.email_verified !== true || !payload.email || !payload.sub) return null;

    return {
      email: payload.email.trim().toLowerCase(),
      name: (payload.name || payload.email.split('@')[0] || 'Student').trim(),
      sub: payload.sub,
    };
  } catch {
    return null;
  }
}

function normalizeSubjectBackend(raw: string): (typeof SUBJECTS)[number] | null {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'physics' || s === 'phy' || s === 'phys') return 'Physics';
  if (
    s === 'chemistry' ||
    s === 'chem' ||
    s === 'organic chemistry' ||
    s === 'inorganic chemistry' ||
    s === 'physical chemistry'
  ) {
    return 'Chemistry';
  }
  if (s === 'mathematics' || s === 'maths' || s === 'math' || s === 'mat') return 'Mathematics';
  return null;
}

function stripUnitNumber(unitName: string): string {
  const cleaned = (unitName || '')
    .trim()
    .replace(/^(?:units?\s*[-–]?\s*(?:\d+|[ivxlcdm]+)|chapter\s*\d+|\d{1,2})\s*[:.\-–]+\s*/i, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s:\-–.]+|[\s:\-–.]+$/g, '')
    .replace(/\bIntegral\s+Calculas\b/gi, 'Integral Calculus')
    .replace(/\bDiffrential\s+Equations\b/gi, 'Differential Equations')
    .replace(/\bp\s*-\s*Block\b/gi, 'p-Block')
    .replace(/\bd\s*-\s*and\s+f\s*-\s*Block\b/gi, 'd- and f-Block');
  return cleaned || 'Unmapped';
}

function shuffleInPlace<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function computeSubjectQuotas(availBySub: Record<string, number>, totalQ: number): Record<string, number> {
  const active = REMAINDER_PRIORITY.filter((s) => (availBySub[s] || 0) > 0);
  if (!active.length || totalQ <= 0) return {};
  const totalAvail = active.reduce((acc, s) => acc + availBySub[s], 0);
  const target = Math.min(totalQ, totalAvail);
  const base = Math.floor(target / active.length);
  const rem = target % active.length;

  const quotas: Record<string, number> = {};
  active.forEach((s, idx) => {
    quotas[s] = Math.min(availBySub[s], base + (idx < rem ? 1 : 0));
  });

  let assigned = Object.values(quotas).reduce((a, b) => a + b, 0);
  while (assigned < target) {
    let progressed = false;
    for (const s of active) {
      if (quotas[s] < availBySub[s]) {
        quotas[s] += 1;
        assigned += 1;
        progressed = true;
        if (assigned >= target) break;
      }
    }
    if (!progressed) break;
  }
  return quotas;
}

function selectBalancedMcqs<T extends { id: string; difficulty?: string }>(pool: T[], n: number): T[] {
  if (n >= pool.length) return shuffleInPlace([...pool]);
  const targetEasy = Math.round(0.35 * n);
  const targetMed = Math.round(0.3 * n);
  const targetHard = Math.max(0, n - targetEasy - targetMed);
  const targets: Record<string, number> = { Easy: targetEasy, Medium: targetMed, Hard: targetHard };

  const buckets: Record<string, T[]> = { Easy: [], Medium: [], Hard: [] };
  for (const q of pool) {
    const d = q.difficulty === 'Easy' || q.difficulty === 'Hard' ? q.difficulty : 'Medium';
    buckets[d].push(q);
  }
  shuffleInPlace(buckets.Easy);
  shuffleInPlace(buckets.Medium);
  shuffleInPlace(buckets.Hard);

  const selected: T[] = [];
  const used = new Set<string>();
  for (const tier of ['Easy', 'Medium', 'Hard']) {
    for (const q of buckets[tier].slice(0, targets[tier])) {
      selected.push(q);
      used.add(q.id);
    }
  }
  if (selected.length < n) {
    const leftover = shuffleInPlace(pool.filter((q) => !used.has(q.id)));
    selected.push(...leftover.slice(0, n - selected.length));
  }
  return shuffleInPlace(selected);
}

// ---------------------------------------------------------------------------
// Main Cloudflare Pages Function Router
// ---------------------------------------------------------------------------
export const onRequest: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  const cors = getCorsHeaders(request, env);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors });
  }

  const rawPath = Array.isArray(params.path) ? params.path.join('/') : String(params.path || '');
  const route = `/${rawPath.replace(/^\/+|\/+$/g, '')}`;
  const method = request.method.toUpperCase();

  try {
    // Public Health, Cloudinary Cloud Name & Google Sign-In Client ID (safe public identifiers)
    if (method === 'GET' && route === '/health') {
      return jsonResponse(
        {
          ok: true,
          cloudinaryCloudName: (env.CLOUDINARY_CLOUD_NAME || '').trim(),
          googleClientId: (env.GOOGLE_CLIENT_ID || '').trim(),
          databaseConfigured: Boolean((env.DATABASE_URL || '').trim()),
        },
        200,
        cors
      );
    }

    if (!env.DATABASE_URL) {
      return jsonResponse({ error: 'DATABASE_URL is not configured in Cloudflare Pages Environment Variables.' }, 500, cors);
    }

    const sql = neon(env.DATABASE_URL);
    const readJson = async <T = Record<string, unknown>>(): Promise<T> => {
      try {
        return (await request.json()) as T;
      } catch {
        return {} as T;
      }
    };

    // =========================================================================
    // PUBLIC READ-ONLY CATALOG (Unit names & counts ONLY — never questions/keys)
    // =========================================================================
    if (method === 'GET' && route === '/public/units') {
      const rows = await sql`
        SELECT subject, unit, COUNT(*)::int AS question_count
        FROM public.questions
        WHERE is_mcq = true
          AND COALESCE(TRIM(unit), '') <> ''
          AND LOWER(TRIM(unit)) <> 'unmapped'
        GROUP BY subject, unit
        ORDER BY subject, unit
      `;
      const bySubject: Record<string, Array<{ unit: string; count: number }>> = {
        Physics: [],
        Chemistry: [],
        Mathematics: [],
      };
      const merged: Record<string, Record<string, number>> = {
        Physics: {},
        Chemistry: {},
        Mathematics: {},
      };
      let totalMcqs = 0;
      for (const r of rows as Array<{ subject: string; unit: string; question_count: number }>) {
        if (!merged[r.subject]) continue;
        const clean = stripUnitNumber(r.unit);
        if (!clean || clean.toLowerCase() === 'unmapped') continue;
        const cnt = Number(r.question_count || 0);
        merged[r.subject][clean] = (merged[r.subject][clean] || 0) + cnt;
        totalMcqs += cnt;
      }
      for (const sub of SUBJECTS) {
        bySubject[sub] = Object.entries(merged[sub])
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([unit, count]) => ({ unit, count }));
      }
      return jsonResponse({ unitsBySubject: bySubject, totalMcqs }, 200, cors);
    }

    // =========================================================================
    // STUDENT AUTHENTICATION (Google Sign-In + Email/Password + Security Q)
    // =========================================================================
    if (method === 'POST' && route === '/auth/student/google') {
      const clientId = (env.GOOGLE_CLIENT_ID || '').trim();
      if (!clientId) {
        return jsonResponse(
          { error: 'GOOGLE_CLIENT_ID is not configured in Cloudflare Pages Environment Variables.' },
          500,
          cors
        );
      }
      const body = await readJson<{ credential?: string }>();
      const credential = (body.credential || '').trim();
      if (!credential) {
        return jsonResponse({ error: 'Missing Google sign-in token.' }, 400, cors);
      }
      const verified = await verifyGoogleIdToken(credential, clientId);
      if (!verified) {
        await new Promise((r) => setTimeout(r, 500));
        return jsonResponse({ error: 'Google sign-in verification failed. Please try again.' }, 401, cors);
      }

      const existing = await sql`
        SELECT id, full_name, email, security_question
        FROM public.students
        WHERE email = ${verified.email}
        LIMIT 1
      `;
      let stu = existing[0] as
        | { id: string; full_name: string; email: string; security_question?: string | null }
        | undefined;

      if (!stu) {
        const randomSecret = bytesToHex(crypto.getRandomValues(new Uint8Array(24)));
        const pwdHash = await hashSecret(randomSecret);
        const inserted = await sql`
          INSERT INTO public.students (full_name, email, password_hash)
          VALUES (${verified.name}, ${verified.email}, ${pwdHash})
          RETURNING id, full_name, email, security_question
        `;
        stu = inserted[0] as { id: string; full_name: string; email: string; security_question?: string | null };
      }

      const token = await signToken(
        { role: 'student', sub: stu.id, email: stu.email, fullName: stu.full_name },
        env
      );
      return jsonResponse(
        {
          token,
          student: {
            id: stu.id,
            full_name: stu.full_name,
            email: stu.email,
            security_question: stu.security_question || null,
          },
        },
        200,
        cors
      );
    }
    if (method === 'POST' && route === '/auth/student/login') {
      const body = await readJson<{ email?: string; password?: string }>();
      const email = (body.email || '').trim().toLowerCase();
      const password = body.password || '';
      if (!email || !password) {
        return jsonResponse({ error: 'Please enter email and password.' }, 400, cors);
      }
      const rows = await sql`SELECT id, full_name, email, password_hash, security_question FROM public.students WHERE email = ${email} LIMIT 1`;
      const stu = rows[0];
      if (!stu || !(await verifySecret(password, stu.password_hash))) {
        await new Promise((r) => setTimeout(r, 600));
        return jsonResponse({ error: 'Invalid email or password.' }, 401, cors);
      }
      const token = await signToken({ role: 'student', sub: stu.id, email: stu.email, fullName: stu.full_name }, env);
      return jsonResponse(
        {
          token,
          student: {
            id: stu.id,
            full_name: stu.full_name,
            email: stu.email,
            security_question: stu.security_question || null,
          },
        },
        200,
        cors
      );
    }

    if (method === 'POST' && route === '/auth/student/register') {
      const body = await readJson<{
        full_name?: string;
        email?: string;
        password?: string;
        security_question?: string;
        security_answer?: string;
      }>();
      const fullName = (body.full_name || '').trim();
      const email = (body.email || '').trim().toLowerCase();
      const password = body.password || '';
      const secQ = (body.security_question || '').trim();
      const secAns = normalizeAnswer(body.security_answer || '');

      if (!fullName || !email.includes('@') || password.length < 6) {
        return jsonResponse({ error: 'Enter valid full name, email, and at least 6-character password.' }, 400, cors);
      }
      if (!secQ || secAns.length < 2) {
        return jsonResponse({ error: 'Please choose a security question and enter an answer (min 2 chars).' }, 400, cors);
      }

      const existing = await sql`SELECT id FROM public.students WHERE email = ${email} LIMIT 1`;
      if (existing.length > 0) {
        return jsonResponse({ error: 'An account with this email already exists. Please Sign In or use Reset Password.' }, 409, cors);
      }

      const pwdHash = await hashSecret(password);
      const ansHash = await hashSecret(secAns);
      const inserted = await sql`
        INSERT INTO public.students (full_name, email, password_hash, security_question, security_answer_hash)
        VALUES (${fullName}, ${email}, ${pwdHash}, ${secQ}, ${ansHash})
        RETURNING id, full_name, email, security_question
      `;
      const stu = inserted[0];
      const token = await signToken({ role: 'student', sub: stu.id, email: stu.email, fullName: stu.full_name }, env);
      return jsonResponse({ token, student: stu }, 201, cors);
    }

    if (method === 'POST' && route === '/auth/student/reset-password') {
      const body = await readJson<{
        email?: string;
        security_question?: string;
        security_answer?: string;
        new_password?: string;
      }>();
      const email = (body.email || '').trim().toLowerCase();
      const secQ = (body.security_question || '').trim();
      const secAns = normalizeAnswer(body.security_answer || '');
      const newPwd = body.new_password || '';

      if (!email.includes('@') || !secQ || !secAns) {
        return jsonResponse({ error: 'Enter registered email, security question, and answer.' }, 400, cors);
      }
      if (newPwd.length < 6) {
        return jsonResponse({ error: 'New password must be at least 6 characters.' }, 400, cors);
      }

      const rows = await sql`SELECT id, security_question, security_answer_hash FROM public.students WHERE email = ${email} LIMIT 1`;
      const stu = rows[0];
      const qMatch = Boolean(stu && (stu.security_question || '').trim() === secQ);
      const aMatch = Boolean(stu && (await verifySecret(secAns, stu.security_answer_hash)));
      if (!qMatch || !aMatch) {
        await new Promise((r) => setTimeout(r, 600));
        return jsonResponse({ error: 'Could not verify your email, security question, and answer.' }, 401, cors);
      }

      const newHash = await hashSecret(newPwd);
      await sql`UPDATE public.students SET password_hash = ${newHash} WHERE id = ${stu.id}`;
      return jsonResponse({ ok: true, message: 'Password updated! You can now sign in with your new password.' }, 200, cors);
    }

    // =========================================================================
    // ADMIN AUTHENTICATION (Email + Password against Cloudflare Env Vars)
    // =========================================================================
    if (method === 'POST' && route === '/auth/admin/login') {
      const expectedEmail = (env.ADMIN_EMAIL || '').trim().toLowerCase();
      const expectedPwd = env.ADMIN_PASSWORD || '';
      if (!expectedEmail || !expectedPwd) {
        return jsonResponse(
          { error: 'ADMIN_EMAIL and ADMIN_PASSWORD must be configured in Cloudflare Pages Environment Variables.' },
          500,
          cors
        );
      }
      const body = await readJson<{ email?: string; password?: string }>();
      const email = (body.email || '').trim().toLowerCase();
      const password = body.password || '';
      const emailOk = timingSafeEqualStr(email, expectedEmail);
      const pwdOk = timingSafeEqualStr(password, expectedPwd);
      if (!emailOk || !pwdOk) {
        await new Promise((r) => setTimeout(r, 700));
        return jsonResponse({ error: 'Invalid admin email or password.' }, 401, cors);
      }
      const token = await signToken({ role: 'admin', sub: expectedEmail, email: expectedEmail }, env);
      return jsonResponse({ token, admin: { email: expectedEmail } }, 200, cors);
    }

    // =========================================================================
    // AUTH GUARD FOR ALL PROTECTED ROUTES
    // =========================================================================
    const session = await verifyToken(request, env);
    if (!session) {
      return jsonResponse({ error: 'Authentication required. Please sign in.' }, 401, cors);
    }

    // =========================================================================
    // PROTECTED STUDENT ROUTES
    // =========================================================================
    if (route.startsWith('/student/') || route.startsWith('/auth/student/')) {
      if (session.role !== 'student') {
        return jsonResponse({ error: 'Student account required.' }, 403, cors);
      }

      if (method === 'POST' && route === '/auth/student/change-password') {
        const body = await readJson<{
          verify_method?: 'password' | 'security_question';
          current_secret?: string;
          new_password?: string;
        }>();
        const newPwd = body.new_password || '';
        if (newPwd.length < 6) {
          return jsonResponse({ error: 'New password must be at least 6 characters.' }, 400, cors);
        }
        const rows = await sql`SELECT id, password_hash, security_answer_hash FROM public.students WHERE id = ${session.sub} LIMIT 1`;
        const stu = rows[0];
        if (!stu) return jsonResponse({ error: 'Account not found.' }, 404, cors);

        const verified =
          body.verify_method === 'security_question'
            ? await verifySecret(normalizeAnswer(body.current_secret || ''), stu.security_answer_hash)
            : await verifySecret(body.current_secret || '', stu.password_hash);

        if (!verified) {
          await new Promise((r) => setTimeout(r, 600));
          return jsonResponse({ error: 'Verification failed. Please check your entry.' }, 401, cors);
        }
        const newHash = await hashSecret(newPwd);
        await sql`UPDATE public.students SET password_hash = ${newHash} WHERE id = ${session.sub}`;
        return jsonResponse({ ok: true }, 200, cors);
      }

      if (method === 'POST' && route === '/auth/student/update-security-question') {
        const body = await readJson<{
          current_password?: string;
          security_question?: string;
          security_answer?: string;
        }>();
        const secQ = (body.security_question || '').trim();
        const secAns = normalizeAnswer(body.security_answer || '');
        if (!secQ || secAns.length < 2) {
          return jsonResponse({ error: 'Security answer must be at least 2 characters.' }, 400, cors);
        }
        const rows = await sql`SELECT id, password_hash FROM public.students WHERE id = ${session.sub} LIMIT 1`;
        const stu = rows[0];
        if (!stu || !(await verifySecret(body.current_password || '', stu.password_hash))) {
          await new Promise((r) => setTimeout(r, 600));
          return jsonResponse({ error: 'Current password is incorrect.' }, 401, cors);
        }
        const ansHash = await hashSecret(secAns);
        await sql`
          UPDATE public.students
          SET security_question = ${secQ}, security_answer_hash = ${ansHash}
          WHERE id = ${session.sub}
        `;
        return jsonResponse({ ok: true, security_question: secQ }, 200, cors);
      }

      if (method === 'GET' && route === '/student/units') {
        const rows = await sql`
          SELECT subject, unit, COUNT(*)::int AS question_count
          FROM public.questions
          WHERE is_mcq = true
            AND COALESCE(TRIM(unit), '') <> ''
            AND LOWER(TRIM(unit)) <> 'unmapped'
          GROUP BY subject, unit
          ORDER BY subject, unit
        `;
        const bySubject: Record<string, Array<{ unit: string; count: number }>> = {
          Physics: [],
          Chemistry: [],
          Mathematics: [],
        };
        const merged: Record<string, Record<string, number>> = {
          Physics: {},
          Chemistry: {},
          Mathematics: {},
        };
        for (const r of rows as Array<{ subject: string; unit: string; question_count: number }>) {
          if (!merged[r.subject]) continue;
          const clean = stripUnitNumber(r.unit);
          if (!clean || clean.toLowerCase() === 'unmapped') continue;
          merged[r.subject][clean] = (merged[r.subject][clean] || 0) + Number(r.question_count || 0);
        }
        for (const sub of SUBJECTS) {
          bySubject[sub] = Object.entries(merged[sub])
            .sort((a, b) => a[0].localeCompare(b[0]))
            .map(([unit, count]) => ({ unit, count }));
        }
        return jsonResponse({ unitsBySubject: bySubject }, 200, cors);
      }

      if (method === 'POST' && route === '/student/tests/start') {
        const body = await readJson<{
          selectedUnitsBySubject?: Record<string, string[]>;
          totalQuestions?: number;
        }>();
        const selectedBySub = body.selectedUnitsBySubject || {};
        const requestedN = Math.max(1, Math.min(180, Math.floor(Number(body.totalQuestions) || 15)));

        const allMcqs = await sql`
          SELECT id, source_file, subject, question_no, question, unit, difficulty,
                 option_1, option_2, option_3, option_4
          FROM public.questions
          WHERE is_mcq = true
        `;

        interface McqPoolRow {
          id: string;
          source_file: string;
          subject: string;
          question_no: string;
          question: string;
          unit: string;
          difficulty?: string;
          option_1: string;
          option_2: string;
          option_3: string;
          option_4: string;
        }

        const poolBySub: Record<string, McqPoolRow[]> = {
          Physics: [],
          Chemistry: [],
          Mathematics: [],
        };

        for (const rawQ of allMcqs as McqPoolRow[]) {
          const allowedUnits = selectedBySub[rawQ.subject];
          if (!Array.isArray(allowedUnits) || allowedUnits.length === 0) continue;
          const cleanU = stripUnitNumber(rawQ.unit);
          if (allowedUnits.includes(cleanU)) {
            poolBySub[rawQ.subject].push({ ...rawQ, unit: cleanU });
          }
        }

        const availCounts: Record<string, number> = {};
        for (const sub of SUBJECTS) {
          if (poolBySub[sub].length > 0) availCounts[sub] = poolBySub[sub].length;
        }
        const quotas = computeSubjectQuotas(availCounts, requestedN);
        const chosen: Array<Record<string, unknown>> = [];
        for (const sub of SUBJECTS) {
          const qty = quotas[sub] || 0;
          if (qty <= 0) continue;
          const picked = selectBalancedMcqs(poolBySub[sub], qty);
          for (const q of picked) {
            // Strip difficulty so Easy/Medium/Hard NEVER leaks to students
            chosen.push({
              id: q.id,
              source_file: q.source_file,
              subject: q.subject,
              question_no: q.question_no,
              question: q.question,
              unit: q.unit,
              option_1: q.option_1,
              option_2: q.option_2,
              option_3: q.option_3,
              option_4: q.option_4,
            });
          }
        }

        if (chosen.length === 0) {
          return jsonResponse({ error: 'No MCQs available for the selected units.' }, 400, cors);
        }

        const activeSubjects = SUBJECTS.filter((s) => (quotas[s] || 0) > 0);
        const selectedUnitNames = Array.from(
          new Set(activeSubjects.flatMap((s) => selectedBySub[s] || []))
        ).sort();

        return jsonResponse(
          {
            questions: chosen,
            subjects: activeSubjects,
            units: selectedUnitNames,
            quotas,
            totalAllottedSec: chosen.length * 120,
          },
          200,
          cors
        );
      }

      if (method === 'POST' && route === '/student/tests/submit') {
        const body = await readJson<{
          questionIds?: string[];
          responses?: Record<string, string | null>;
          flags?: Record<string, string[]>;
          subjects?: string[];
          units?: string[];
          timeTakenSec?: number;
          totalAllottedSec?: number;
        }>();

        const qIds = Array.isArray(body.questionIds) ? body.questionIds.filter(Boolean) : [];
        if (qIds.length === 0) {
          return jsonResponse({ error: 'No test questions provided.' }, 400, cors);
        }

        await ensureExplanationColumn(sql);
        const dbQuestions = await sql`
          SELECT id, source_file, subject, question_no, question, unit,
                 option_1, option_2, option_3, option_4, correct_answer, explanation
          FROM public.questions
          WHERE id = ANY(${qIds}::uuid[])
        `;
        interface SubmittedDbQ {
          id: string;
          source_file: string;
          subject: string;
          question_no: string;
          question: string;
          unit: string;
          option_1: string;
          option_2: string;
          option_3: string;
          option_4: string;
          correct_answer: string;
          explanation: string;
        }
        const typedDbQs = dbQuestions as SubmittedDbQ[];
        const qMap = new Map<string, SubmittedDbQ>(typedDbQs.map((q) => [q.id, q]));
        const orderedQs: SubmittedDbQ[] = qIds
          .map((id) => qMap.get(id))
          .filter((item): item is SubmittedDbQ => Boolean(item));
        if (orderedQs.length === 0) {
          return jsonResponse({ error: 'Matching questions not found.' }, 404, cors);
        }

        const responses = body.responses || {};
        const flags = body.flags || {};
        const totalAllotted = Math.max(60, Number(body.totalAllottedSec) || orderedQs.length * 120);
        const timeTaken = Math.min(Math.max(1, Math.floor(Number(body.timeTakenSec) || 1)), totalAllotted);

        let correctCnt = 0;
        let wrongCnt = 0;
        let skippedCnt = 0;
        let marksObtained = 0;

        const reviewRows = orderedQs.map((q) => {
          const selRaw = responses[q.id];
          const sel = selRaw === '1' || selRaw === '2' || selRaw === '3' || selRaw === '4' ? selRaw : null;
          const corr = String(q.correct_answer || '').trim();
          let status: 'correct' | 'wrong' | 'skipped';
          let delta: number;
          if (!sel) {
            skippedCnt += 1;
            status = 'skipped';
            delta = 0;
          } else if (sel === corr) {
            correctCnt += 1;
            status = 'correct';
            delta = 4;
          } else {
            wrongCnt += 1;
            status = 'wrong';
            delta = -1;
          }
          marksObtained += delta;
          return {
            question: { ...q, unit: stripUnitNumber(q.unit) },
            selected: sel,
            correct: corr,
            status,
            delta,
          };
        });

        const subjectsCovered = (body.subjects && body.subjects.length ? body.subjects : Array.from(new Set(orderedQs.map((q) => q.subject)))).join(', ');
        const unitsCovered = (body.units && body.units.length ? body.units : Array.from(new Set(orderedQs.map((q) => stripUnitNumber(q.unit))))).join(', ');

        const attemptRows = await sql`
          INSERT INTO public.test_attempts (
            student_id, subjects_covered, units_covered, total_questions, full_marks,
            marks_obtained, correct_count, wrong_count, skipped_count,
            time_taken_sec, total_allotted_sec
          )
          VALUES (
            ${session.sub}, ${subjectsCovered}, ${unitsCovered}, ${orderedQs.length}, ${orderedQs.length * 4},
            ${marksObtained}, ${correctCnt}, ${wrongCnt}, ${skippedCnt},
            ${timeTaken}, ${totalAllotted}
          )
          RETURNING *
        `;
        const attempt = attemptRows[0];

        const answerPayload = reviewRows.map((r) => ({
          attempt_id: attempt.id,
          question_id: r.question.id,
          selected_option: r.selected,
          correct_answer: r.correct,
          status: r.status,
          marks_awarded: r.delta,
        }));
        if (answerPayload.length > 0) {
          await sql`
            INSERT INTO public.attempt_answers (
              attempt_id, question_id, selected_option, correct_answer, status, marks_awarded
            )
            SELECT
              x.attempt_id, x.question_id, x.selected_option, x.correct_answer, x.status, x.marks_awarded
            FROM jsonb_to_recordset(${JSON.stringify(answerPayload)}::jsonb)
              AS x(
                attempt_id uuid,
                question_id uuid,
                selected_option text,
                correct_answer text,
                status text,
                marks_awarded integer
              )
          `;
        }

        const flagPayload: Array<{
          question_id: string;
          student_id: string;
          attempt_id: string;
          reasons: string;
        }> = [];
        for (const [qid, reasons] of Object.entries(flags)) {
          if (!qMap.has(qid) || !Array.isArray(reasons) || reasons.length === 0) continue;
          const cleanReasons = reasons.map((r) => String(r).trim()).filter(Boolean).join(', ');
          if (!cleanReasons) continue;
          flagPayload.push({
            question_id: qid,
            student_id: session.sub,
            attempt_id: attempt.id,
            reasons: cleanReasons,
          });
        }
        if (flagPayload.length > 0) {
          await sql`
            INSERT INTO public.question_flags (question_id, student_id, attempt_id, reasons, note, status)
            SELECT x.question_id, x.student_id, x.attempt_id, x.reasons, '', 'open'
            FROM jsonb_to_recordset(${JSON.stringify(flagPayload)}::jsonb)
              AS x(question_id uuid, student_id uuid, attempt_id uuid, reasons text)
          `;
        }
        const flaggedCount = flagPayload.length;

        return jsonResponse({ attempt, rows: reviewRows, flaggedCount }, 201, cors);
      }

      if (method === 'GET' && route === '/student/attempts') {
        const attempts = await sql`
          SELECT * FROM public.test_attempts
          WHERE student_id = ${session.sub}
          ORDER BY test_date DESC
          LIMIT 200
        `;
        return jsonResponse({ attempts }, 200, cors);
      }

      const attemptDetailMatch = route.match(/^\/student\/attempts\/([0-9a-f-]{36})$/i);
      if (method === 'GET' && attemptDetailMatch) {
        const attemptId = attemptDetailMatch[1];
        const attRows = await sql`
          SELECT * FROM public.test_attempts
          WHERE id = ${attemptId} AND student_id = ${session.sub}
          LIMIT 1
        `;
        if (!attRows[0]) return jsonResponse({ error: 'Attempt not found.' }, 404, cors);

        await ensureExplanationColumn(sql);
        const ansRows = await sql`
          SELECT aa.selected_option, aa.correct_answer, aa.status, aa.marks_awarded,
                 q.id, q.source_file, q.subject, q.question_no, q.question, q.unit,
                 q.option_1, q.option_2, q.option_3, q.option_4, q.explanation
          FROM public.attempt_answers aa
          JOIN public.questions q ON q.id = aa.question_id
          WHERE aa.attempt_id = ${attemptId}
        `;

        const reviewRows = (ansRows as Array<Record<string, unknown>>).map((r) => ({
          question: {
            id: String(r.id || ''),
            source_file: String(r.source_file || ''),
            subject: String(r.subject || ''),
            question_no: String(r.question_no || ''),
            question: String(r.question || ''),
            unit: stripUnitNumber(String(r.unit || '')),
            option_1: String(r.option_1 || ''),
            option_2: String(r.option_2 || ''),
            option_3: String(r.option_3 || ''),
            option_4: String(r.option_4 || ''),
            correct_answer: String(r.correct_answer || ''),
            explanation: String(r.explanation || ''),
          },
          selected: r.selected_option,
          correct: r.correct_answer,
          status: r.status,
          delta: r.marks_awarded,
        }));

        return jsonResponse({ attempt: attRows[0], rows: reviewRows }, 200, cors);
      }

      const explainMatch = route.match(/^\/student\/questions\/([0-9a-f-]{36})\/explain$/i);
      if (method === 'POST' && explainMatch) {
        const questionId = explainMatch[1];
        await ensureExplanationColumn(sql);

        // Only allow explaining questions the student has already submitted in an attempt
        const submittedCheck = await sql`
          SELECT 1
          FROM public.attempt_answers aa
          JOIN public.test_attempts ta ON ta.id = aa.attempt_id
          WHERE aa.question_id = ${questionId}::uuid
            AND ta.student_id = ${session.sub}::uuid
          LIMIT 1
        `;
        if (submittedCheck.length === 0) {
          return jsonResponse(
            { error: 'Solutions are available only after submitting a mock test containing this question.' },
            403,
            cors
          );
        }

        const qRows = await sql`
          SELECT id, subject, unit, question, option_1, option_2, option_3, option_4, correct_answer, explanation
          FROM public.questions
          WHERE id = ${questionId}::uuid
          LIMIT 1
        `;
        const q = qRows[0] as
          | {
              id: string;
              subject: string;
              unit: string;
              question: string;
              option_1: string;
              option_2: string;
              option_3: string;
              option_4: string;
              correct_answer: string;
              explanation: string;
            }
          | undefined;
        if (!q) return jsonResponse({ error: 'Question not found.' }, 404, cors);

        const existingExpl = String(q.explanation || '').trim();
        if (existingExpl) {
          return jsonResponse({ explanation: existingExpl, cached: true }, 200, cors);
        }

        const geminiKey = (env.GEMINI_API_KEY || '').trim();
        const groqKey = (env.GROQ_API_KEY || '').trim();
        if (!geminiKey && !groqKey) {
          return jsonResponse(
            {
              error:
                'AI explanations are not enabled yet. Set GEMINI_API_KEY or GROQ_API_KEY in Cloudflare Pages Environment Variables.',
            },
            503,
            cors
          );
        }

        const systemPrompt =
          'You are an expert JEE Main Physics, Chemistry, and Mathematics teacher. Give concise, mathematically accurate, step-by-step exam solutions using clean $...$ inline LaTeX.';
        const prompt = [
          `Subject: ${q.subject}`,
          `Chapter: ${stripUnitNumber(q.unit)}`,
          `Question: ${q.question}`,
          `Option (1): ${q.option_1}`,
          `Option (2): ${q.option_2}`,
          `Option (3): ${q.option_3}`,
          `Option (4): ${q.option_4}`,
          `Official Correct Option: (${q.correct_answer})`,
          '',
          'Write a clear, accurate, step-by-step JEE Main solution proving why the official correct option is right. Use inline LaTeX wrapped in $...$ for math expressions. Keep it concise (under 220 words).',
        ].join('\n');

        let generated = '';
        let providerUsed = '';
        let lastErr = '';

        // 1) Primary + fallback Gemini models
        if (geminiKey) {
          const ai = new GoogleGenAI({
            apiKey: geminiKey,
            httpOptions: {
              headers: {
                'User-Agent': 'aistudio-build',
              },
            },
          });
          const geminiModels = Array.from(
            new Set(
              [
                (env.GEMINI_MODEL || '').trim(),
                'gemini-4-hydrogen',
                'gemini-3.5-flash-lite',
                'gemini-4-neon',
              ].filter(Boolean)
            )
          );
          for (let i = 0; i < geminiModels.length; i++) {
            const m = geminiModels[i];
            try {
              const aiRes = await ai.models.generateContent({
                model: m,
                contents: prompt,
                config: {
                  systemInstruction: systemPrompt,
                },
              });
              const txt = (aiRes.text || '').trim();
              if (txt) {
                generated = txt;
                providerUsed = `gemini:${m}`;
                break;
              }
            } catch (e) {
              lastErr = e instanceof Error ? e.message : 'Gemini request failed';
              if (i < geminiModels.length - 1) {
                await new Promise((r) => setTimeout(r, 250));
              }
            }
          }
        }

        // 2) Groq fallback (OpenAI-compatible REST API, zero extra packages)
        if (!generated && groqKey) {
          const groqModels = Array.from(
            new Set(
              [
                (env.GROQ_MODEL || '').trim(),
                'llama-3.3-70b-versatile',
                'llama-3.1-8b-instant',
              ].filter(Boolean)
            )
          );
          for (let i = 0; i < groqModels.length; i++) {
            const gm = groqModels[i];
            try {
              const gRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
                method: 'POST',
                headers: {
                  Authorization: `Bearer ${groqKey}`,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                  model: gm,
                  temperature: 0.2,
                  max_tokens: 550,
                  messages: [
                    { role: 'system', content: systemPrompt },
                    { role: 'user', content: prompt },
                  ],
                }),
              });
              if (!gRes.ok) {
                const errTxt = await gRes.text().catch(() => '');
                throw new Error(`Groq HTTP ${gRes.status}: ${errTxt.slice(0, 160)}`);
              }
              const gJson = (await gRes.json()) as {
                choices?: Array<{ message?: { content?: string } }>;
              };
              const txt = (gJson.choices?.[0]?.message?.content || '').trim();
              if (txt) {
                generated = txt;
                providerUsed = `groq:${gm}`;
                break;
              }
            } catch (e) {
              lastErr = e instanceof Error ? e.message : 'Groq request failed';
              if (i < groqModels.length - 1) {
                await new Promise((r) => setTimeout(r, 250));
              }
            }
          }
        }

        if (!generated) {
          const isBusy = /503|429|unavailable|high demand|overloaded|rate|quota/i.test(lastErr);
          return jsonResponse(
            {
              error: isBusy
                ? 'AI solver is temporarily busy due to high demand. Please click Explain Solution again in a few seconds.'
                : 'Could not generate solution right now. Please try again in a moment.',
            },
            isBusy ? 503 : 502,
            cors
          );
        }

        await sql`
          UPDATE public.questions
          SET explanation = ${generated}
          WHERE id = ${questionId}::uuid
        `;

        return jsonResponse({ explanation: generated, cached: false, provider: providerUsed }, 200, cors);
      }

      const attemptDlMatch = route.match(/^\/student\/attempts\/([0-9a-f-]{36})\/(?:downloaded|booklet-downloaded)$/i);
      if (method === 'POST' && attemptDlMatch) {
        const attemptId = attemptDlMatch[1];
        const updated = await sql`
          UPDATE public.test_attempts
          SET booklet_downloaded_at = now()
          WHERE id = ${attemptId} AND student_id = ${session.sub}
          RETURNING id, booklet_downloaded_at
        `;
        if (!updated[0]) return jsonResponse({ error: 'Attempt not found.' }, 404, cors);
        return jsonResponse({ ok: true, booklet_downloaded_at: updated[0].booklet_downloaded_at }, 200, cors);
      }

      return jsonResponse({ error: 'Student endpoint not found.' }, 404, cors);
    }

    // =========================================================================
    // PROTECTED ADMIN ROUTES
    // =========================================================================
    if (route.startsWith('/admin/')) {
      if (session.role !== 'admin') {
        return jsonResponse({ error: 'Admin privileges required.' }, 403, cors);
      }

      // --- Syllabus Units ---
      if (method === 'GET' && route === '/admin/syllabus') {
        const units = await sql`
          SELECT id, subject, unit_name, keywords, source_file, created_at
          FROM public.syllabus_units
          ORDER BY subject, unit_name
        `;
        return jsonResponse({ units }, 200, cors);
      }

      if (method === 'POST' && route === '/admin/syllabus') {
        const body = await readJson<{
          units?: Array<{ subject: string; unit_name: string; keywords: string[] }>;
          sourceFile?: string;
          replaceExisting?: boolean;
        }>();
        const units = Array.isArray(body.units) ? body.units : [];
        if (units.length === 0) {
          return jsonResponse({ error: 'No parsed units provided.' }, 400, cors);
        }
        if (body.replaceExisting) {
          await sql`DELETE FROM public.syllabus_units`;
        }
        const sourceFile = (body.sourceFile || 'syllabus.txt').slice(0, 200);
        const unitMap = new Map<
          string,
          { subject: string; unit_name: string; keywords: string[]; source_file: string }
        >();
        for (const u of units) {
          if (!SUBJECTS.includes(u.subject as (typeof SUBJECTS)[number])) continue;
          const cleanName = stripUnitNumber(u.unit_name);
          if (!cleanName || cleanName === 'Unmapped') continue;
          const kws = Array.isArray(u.keywords)
            ? u.keywords.map((k) => String(k)).filter(Boolean).slice(0, 60)
            : [];
          unitMap.set(`${u.subject}::${cleanName}`, {
            subject: u.subject,
            unit_name: cleanName,
            keywords: kws,
            source_file: sourceFile,
          });
        }
        const cleanUnits = Array.from(unitMap.values());
        if (cleanUnits.length === 0) {
          return jsonResponse({ error: 'No valid Physics/Chemistry/Mathematics units found.' }, 400, cors);
        }
        await sql`
          INSERT INTO public.syllabus_units (subject, unit_name, keywords, source_file)
          SELECT
            x.subject,
            x.unit_name,
            COALESCE(ARRAY(SELECT jsonb_array_elements_text(x.keywords)), '{}'::text[]),
            x.source_file
          FROM jsonb_to_recordset(${JSON.stringify(cleanUnits)}::jsonb)
            AS x(subject text, unit_name text, keywords jsonb, source_file text)
          ON CONFLICT (subject, unit_name)
          DO UPDATE SET keywords = EXCLUDED.keywords, source_file = EXCLUDED.source_file
        `;
        await sql`
          INSERT INTO public.admin_uploads (upload_type, file_name, storage_path, rows_processed)
          VALUES ('syllabus', ${sourceFile}, 'neon:syllabus_units', ${cleanUnits.length})
        `;
        return jsonResponse({ ok: true, count: cleanUnits.length }, 200, cors);
      }

      // --- Cloudinary Signed Upload & Existing Image List (Zero Credit Card) ---
      if (method === 'GET' && route === '/admin/cloudinary/existing') {
        const cloudName = (env.CLOUDINARY_CLOUD_NAME || '').trim();
        const apiKey = (env.CLOUDINARY_API_KEY || '').trim();
        const apiSecret = (env.CLOUDINARY_API_SECRET || '').trim();
        if (!cloudName || !apiKey || !apiSecret) {
          return jsonResponse({ error: 'Cloudinary env vars are not configured.' }, 400, cors);
        }
        const existingNames: string[] = [];
        let nextCursor: string | undefined;
        const basicAuth = btoa(`${apiKey}:${apiSecret}`);

        for (let page = 0; page < 15; page++) {
          const url = new URL(`https://api.cloudinary.com/v1_1/${cloudName}/resources/image/upload`);
          url.searchParams.set('prefix', 'jee_option_images/');
          url.searchParams.set('max_results', '500');
          if (nextCursor) url.searchParams.set('next_cursor', nextCursor);

          const res = await fetch(url.toString(), {
            headers: { Authorization: `Basic ${basicAuth}` },
          });
          if (!res.ok) break;
          const data = (await res.json()) as {
            resources?: Array<{ public_id: string; format?: string }>;
            next_cursor?: string;
          };
          for (const item of data.resources || []) {
            const stem = item.public_id.replace(/^jee_option_images\//, '');
            existingNames.push(stem);
            if (item.format) existingNames.push(`${stem}.${item.format}`);
          }
          if (!data.next_cursor) break;
          nextCursor = data.next_cursor;
        }
        return jsonResponse({ cloudName, existing: existingNames }, 200, cors);
      }

      if (method === 'POST' && route === '/admin/cloudinary/sign') {
        const cloudName = (env.CLOUDINARY_CLOUD_NAME || '').trim();
        const apiKey = (env.CLOUDINARY_API_KEY || '').trim();
        const apiSecret = (env.CLOUDINARY_API_SECRET || '').trim();
        if (!cloudName || !apiKey || !apiSecret) {
          return jsonResponse(
            { error: 'Configure CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET in Cloudflare Pages.' },
            400,
            cors
          );
        }
        const body = await readJson<{ publicId?: string }>();
        const safeId = (body.publicId || '')
          .replace(/\.[^.]+$/, '')
          .replace(/[^a-zA-Z0-9._-]/g, '_')
          .slice(0, 180);
        if (!safeId) {
          return jsonResponse({ error: 'Valid filename/publicId required.' }, 400, cors);
        }
        const timestamp = Math.floor(Date.now() / 1000);
        const folder = 'jee_option_images';
        const overwrite = 'true';
        const toSign = `folder=${folder}&overwrite=${overwrite}&public_id=${safeId}&timestamp=${timestamp}${apiSecret}`;
        const signature = await sha1Hex(toSign);
        return jsonResponse(
          { cloudName, apiKey, timestamp, folder, overwrite, publicId: safeId, signature },
          200,
          cors
        );
      }

      if (method === 'POST' && route === '/admin/uploads/log') {
        const body = await readJson<{ uploadType?: string; fileName?: string; storagePath?: string; rowsProcessed?: number }>();
        const uType = body.uploadType === 'syllabus' || body.uploadType === 'questions_csv' ? body.uploadType : 'option_images';
        await sql`
          INSERT INTO public.admin_uploads (upload_type, file_name, storage_path, rows_processed)
          VALUES (${uType}, ${String(body.fileName || 'upload').slice(0, 200)}, ${String(body.storagePath || 'cloudinary:jee_option_images').slice(0, 200)}, ${Number(body.rowsProcessed) || 0})
        `;
        return jsonResponse({ ok: true }, 200, cors);
      }

      // --- Questions Bank & Chunked CSV Upsert ---
      if (method === 'POST' && route === '/admin/questions/upsert') {
        await ensureExplanationColumn(sql);
        const body = await readJson<{
          rows?: Array<{
            source_file: string;
            subject: string;
            question_no: string;
            question: string;
            unit: string;
            difficulty: string;
            option_1: string;
            option_2: string;
            option_3: string;
            option_4: string;
            correct_answer: string;
            explanation?: string;
            is_mcq: boolean;
            content_hash?: string;
          }>;
        }>();
        const rows = Array.isArray(body.rows) ? body.rows : [];
        if (rows.length === 0) return jsonResponse({ ok: true, processed: 0 }, 200, cors);

        const cloudName = (env.CLOUDINARY_CLOUD_NAME || '').trim();
        const rewriteOpt = (val: string): string => {
          const m = (val || '').trim().match(/^\[Image:\s*(.+?)\]$/);
          if (!m || !cloudName) return val || '';
          const ref = m[1].trim();
          if (ref.startsWith('http://') || ref.startsWith('https://')) return `[Image: ${ref}]`;
          const base = ref.split(/[\\/]/).pop() || ref;
          const stem = base.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9._-]/g, '_');
          return `[Image: https://res.cloudinary.com/${cloudName}/image/upload/jee_option_images/${stem}]`;
        };

        const dedupMap = new Map<
          string,
          {
            source_file: string;
            subject: string;
            question_no: string;
            question: string;
            unit: string;
            difficulty: string;
            option_1: string;
            option_2: string;
            option_3: string;
            option_4: string;
            correct_answer: string;
            explanation: string;
            is_mcq: boolean;
            content_hash: string;
          }
        >();
        for (const r of rows) {
          const subject = normalizeSubjectBackend(r.subject);
          if (!subject) {
            return jsonResponse(
              { error: `Invalid subject "${String(r.subject || '')}" on question "${String(r.question_no || '')}". Expected Physics, Chemistry, or Mathematics.` },
              400,
              cors
            );
          }
          const difficulty = r.difficulty === 'Easy' || r.difficulty === 'Hard' ? r.difficulty : 'Medium';
          const o1 = rewriteOpt(r.option_1);
          const o2 = rewriteOpt(r.option_2);
          const o3 = rewriteOpt(r.option_3);
          const o4 = rewriteOpt(r.option_4);
          const normRaw = `${subject}|${r.question || ''}|${r.option_1 || ''}|${r.option_2 || ''}|${r.option_3 || ''}|${r.option_4 || ''}`
            .toLowerCase()
            .replace(/\s+/g, '');
          const cHash = (r.content_hash || '').trim() || (await sha256Hex(normRaw));
          const unitClean = stripUnitNumber(r.unit || 'Unmapped');

          dedupMap.set(cHash, {
            source_file: r.source_file || 'upload.csv',
            subject,
            question_no: String(r.question_no || ''),
            question: r.question || '',
            unit: unitClean,
            difficulty,
            option_1: o1,
            option_2: o2,
            option_3: o3,
            option_4: o4,
            correct_answer: String(r.correct_answer || 'Unknown').trim() || 'Unknown',
            explanation: String(r.explanation || '').trim(),
            is_mcq: Boolean(r.is_mcq),
            content_hash: cHash,
          });
        }

        const cleanRows = Array.from(dedupMap.values());
        if (cleanRows.length > 0) {
          await sql`
            INSERT INTO public.questions (
              source_file, subject, question_no, question, unit, difficulty,
              option_1, option_2, option_3, option_4, correct_answer, explanation, is_mcq, content_hash
            )
            SELECT
              x.source_file, x.subject, x.question_no, x.question, x.unit, x.difficulty,
              x.option_1, x.option_2, x.option_3, x.option_4, x.correct_answer, x.explanation, x.is_mcq, x.content_hash
            FROM jsonb_to_recordset(${JSON.stringify(cleanRows)}::jsonb)
              AS x(
                source_file text,
                subject text,
                question_no text,
                question text,
                unit text,
                difficulty text,
                option_1 text,
                option_2 text,
                option_3 text,
                option_4 text,
                correct_answer text,
                explanation text,
                is_mcq boolean,
                content_hash text
              )
            ON CONFLICT (content_hash) DO UPDATE SET
              subject = EXCLUDED.subject,
              unit = EXCLUDED.unit,
              difficulty = EXCLUDED.difficulty,
              option_1 = EXCLUDED.option_1,
              option_2 = EXCLUDED.option_2,
              option_3 = EXCLUDED.option_3,
              option_4 = EXCLUDED.option_4,
              correct_answer = EXCLUDED.correct_answer,
              explanation = CASE WHEN EXCLUDED.explanation <> '' THEN EXCLUDED.explanation ELSE public.questions.explanation END,
              is_mcq = EXCLUDED.is_mcq
          `;
        }
        return jsonResponse({ ok: true, processed: cleanRows.length }, 200, cors);
      }

      if (method === 'GET' && route === '/admin/questions') {
        await ensureExplanationColumn(sql);
        const url = new URL(request.url);
        const subject = url.searchParams.get('subject') || 'All';
        const type = url.searchParams.get('type') || 'All';
        const limit = Math.min(500, Math.max(25, Number(url.searchParams.get('limit')) || 100));
        const search = (url.searchParams.get('search') || '').trim();

        const statsRows = await sql`
          SELECT
            COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE is_mcq = true)::int AS mcq_count,
            COUNT(*) FILTER (WHERE is_mcq = false)::int AS non_mcq_count
          FROM public.questions
        `;

        const subFilter = subject !== 'All' ? subject : null;
        const mcqFilter = type === 'MCQs Only' ? true : type === 'Non-MCQ / Unknown' ? false : null;
        const searchLike = search ? `%${search}%` : null;

        const rows = await sql`
          SELECT id, source_file, subject, question_no, question, unit, difficulty,
                 option_1, option_2, option_3, option_4, correct_answer, explanation, is_mcq
          FROM public.questions
          WHERE (${subFilter}::text IS NULL OR subject = ${subFilter})
            AND (${mcqFilter}::boolean IS NULL OR is_mcq = ${mcqFilter})
            AND (${searchLike}::text IS NULL OR question ILIKE ${searchLike} OR unit ILIKE ${searchLike} OR question_no ILIKE ${searchLike})
          ORDER BY subject, question_no
          LIMIT ${limit}
        `;
        return jsonResponse({ stats: statsRows[0], questions: rows }, 200, cors);
      }

      if (method === 'GET' && route === '/admin/questions/export') {
        await ensureExplanationColumn(sql);
        const url = new URL(request.url);
        const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);
        const limit = Math.min(2000, Math.max(100, Number(url.searchParams.get('limit')) || 1000));
        const rows = await sql`
          SELECT id, source_file, subject, question_no, question, unit, difficulty,
                 option_1, option_2, option_3, option_4, correct_answer, explanation, is_mcq
          FROM public.questions
          ORDER BY subject, question_no, id
          OFFSET ${offset}
          LIMIT ${limit}
        `;
        return jsonResponse({ questions: rows }, 200, cors);
      }

      if (method === 'POST' && route === '/admin/questions/remap') {
        const body = await readJson<{ updates?: Array<{ id: string; subject?: string; unit: string }> }>();
        const updates = Array.isArray(body.updates) ? body.updates : [];
        const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        const updateMap = new Map<string, { id: string; subject: string | null; unit: string }>();
        for (const item of updates) {
          if (!item.id || !item.unit || !uuidRe.test(item.id)) continue;
          const normSub = item.subject ? normalizeSubjectBackend(item.subject) : null;
          updateMap.set(item.id, {
            id: item.id,
            subject: normSub,
            unit: stripUnitNumber(item.unit),
          });
        }
        const cleanUpdates = Array.from(updateMap.values());
        if (cleanUpdates.length > 0) {
          await sql`
            UPDATE public.questions AS q
            SET
              subject = COALESCE(v.subject, q.subject),
              unit = v.unit
            FROM jsonb_to_recordset(${JSON.stringify(cleanUpdates)}::jsonb)
              AS v(id uuid, subject text, unit text)
            WHERE q.id = v.id
          `;
        }
        // Also normalize known NTA syllabus PDF typos in stored unit names
        await sql`
          UPDATE public.syllabus_units
          SET unit_name = CASE
            WHEN unit_name ILIKE '%Integral Calculas%' THEN regexp_replace(unit_name, 'Integral\\s+Calculas', 'Integral Calculus', 'gi')
            WHEN unit_name ILIKE '%Diffrential Equations%' THEN regexp_replace(unit_name, 'Diffrential\\s+Equations', 'Differential Equations', 'gi')
            ELSE unit_name
          END
          WHERE unit_name ILIKE '%Integral Calculas%' OR unit_name ILIKE '%Diffrential Equations%'
        `;
        await sql`
          UPDATE public.questions
          SET unit = CASE
            WHEN unit ILIKE '%Integral Calculas%' THEN regexp_replace(unit, 'Integral\\s+Calculas', 'Integral Calculus', 'gi')
            WHEN unit ILIKE '%Diffrential Equations%' THEN regexp_replace(unit, 'Diffrential\\s+Equations', 'Differential Equations', 'gi')
            ELSE unit
          END
          WHERE unit ILIKE '%Integral Calculas%' OR unit ILIKE '%Diffrential Equations%'
        `;
        return jsonResponse({ ok: true, changed: cleanUpdates.length }, 200, cors);
      }

      const qPatchMatch = route.match(/^\/admin\/questions\/([0-9a-f-]{36})$/i);
      if (method === 'PATCH' && qPatchMatch) {
        await ensureExplanationColumn(sql);
        const qid = qPatchMatch[1];
        const body = await readJson<Record<string, unknown>>();
        const subject = SUBJECTS.includes(body.subject as (typeof SUBJECTS)[number]) ? String(body.subject) : undefined;
        const unit = typeof body.unit === 'string' ? stripUnitNumber(body.unit) : undefined;
        const difficulty =
          body.difficulty === 'Easy' || body.difficulty === 'Medium' || body.difficulty === 'Hard'
            ? body.difficulty
            : undefined;

        const existing = await sql`SELECT * FROM public.questions WHERE id = ${qid} LIMIT 1`;
        if (!existing[0]) return jsonResponse({ error: 'Question not found.' }, 404, cors);
        const cur = existing[0];

        const updated = await sql`
          UPDATE public.questions
          SET
            subject = ${subject ?? cur.subject},
            unit = ${unit ?? cur.unit},
            difficulty = ${difficulty ?? cur.difficulty},
            question = ${typeof body.question === 'string' ? body.question : cur.question},
            option_1 = ${typeof body.option_1 === 'string' ? body.option_1 : cur.option_1},
            option_2 = ${typeof body.option_2 === 'string' ? body.option_2 : cur.option_2},
            option_3 = ${typeof body.option_3 === 'string' ? body.option_3 : cur.option_3},
            option_4 = ${typeof body.option_4 === 'string' ? body.option_4 : cur.option_4},
            correct_answer = ${typeof body.correct_answer === 'string' ? body.correct_answer.trim() || 'Unknown' : cur.correct_answer},
            explanation = ${typeof body.explanation === 'string' ? body.explanation.trim() : cur.explanation || ''},
            is_mcq = ${typeof body.is_mcq === 'boolean' ? body.is_mcq : cur.is_mcq}
          WHERE id = ${qid}
          RETURNING *
        `;
        return jsonResponse({ ok: true, question: updated[0] }, 200, cors);
      }

      // --- Student-Flagged Questions Review ---
      if (method === 'GET' && route === '/admin/flags') {
        await ensureExplanationColumn(sql);
        const url = new URL(request.url);
        const status = url.searchParams.get('status') || 'open';
        const statusFilter = status !== 'All' ? status : null;
        const rows = await sql`
          SELECT
            f.id AS flag_id, f.question_id, f.reasons, f.note, f.status AS flag_status, f.created_at,
            q.source_file, q.subject, q.question_no, q.question, q.unit, q.difficulty,
            q.option_1, q.option_2, q.option_3, q.option_4, q.correct_answer, q.explanation, q.is_mcq
          FROM public.question_flags f
          JOIN public.questions q ON q.id = f.question_id
          WHERE (${statusFilter}::text IS NULL OR f.status = ${statusFilter})
          ORDER BY f.created_at DESC
          LIMIT 200
        `;
        return jsonResponse({ flags: rows }, 200, cors);
      }

      const flagPatchMatch = route.match(/^\/admin\/flags\/([0-9a-f-]{36})$/i);
      if (method === 'PATCH' && flagPatchMatch) {
        await ensureExplanationColumn(sql);
        const flagId = flagPatchMatch[1];
        const body = await readJson<{
          action?: 'resolve' | 'dismiss';
          questionFix?: {
            question_id: string;
            subject: string;
            unit: string;
            question: string;
            option_1: string;
            option_2: string;
            option_3: string;
            option_4: string;
            correct_answer: string;
            explanation?: string;
            is_mcq: boolean;
          };
        }>();

        if (body.action === 'resolve' && body.questionFix?.question_id) {
          const fx = body.questionFix;
          const safeSub = SUBJECTS.includes(fx.subject as (typeof SUBJECTS)[number]) ? fx.subject : 'Physics';
          await sql`
            UPDATE public.questions
            SET
              subject = ${safeSub},
              unit = ${stripUnitNumber(fx.unit)},
              question = ${fx.question},
              option_1 = ${fx.option_1},
              option_2 = ${fx.option_2},
              option_3 = ${fx.option_3},
              option_4 = ${fx.option_4},
              correct_answer = ${fx.correct_answer.trim() || 'Unknown'},
              explanation = ${typeof fx.explanation === 'string' ? fx.explanation.trim() : ''},
              is_mcq = ${Boolean(fx.is_mcq)}
            WHERE id = ${fx.question_id}
          `;
          await sql`UPDATE public.question_flags SET status = 'resolved' WHERE id = ${flagId}`;
          return jsonResponse({ ok: true, status: 'resolved' }, 200, cors);
        }

        await sql`UPDATE public.question_flags SET status = 'dismissed' WHERE id = ${flagId}`;
        return jsonResponse({ ok: true, status: 'dismissed' }, 200, cors);
      }

      return jsonResponse({ error: 'Admin endpoint not found.' }, 404, cors);
    }

    return jsonResponse({ error: 'API route not found.' }, 404, cors);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected server error';
    return jsonResponse({ error: message }, 500, cors);
  }
};
