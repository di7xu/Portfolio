import crypto from 'crypto';

// SHA-256 digest of the default secondary password (never stored in plaintext in frontend)
const DEFAULT_PASSWORD_HASH = '4fa83e1e46528a4f6bf03c6f90babcce55ae1789b315a7dd5c4d8770540e26f8';
export const SESSION_COOKIE_NAME = 'portfolio_admin_session';

function getSessionSecret() {
  const envSecret = process.env.ADMIN_SESSION_SECRET || process.env.SESSION_SECRET;
  if (envSecret && envSecret.trim().length >= 16) {
    return crypto.createHash('sha256').update(envSecret.trim()).digest();
  }
  return crypto
    .createHash('sha256')
    .update(`${DEFAULT_PASSWORD_HASH}:${process.env.GROQ_API_KEY || 'local'}:portfolio-session-v1`)
    .digest();
}

export function getGoogleClientId() {
  return (process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID || '').trim();
}

export function getAllowedEmails() {
  const raw = process.env.ADMIN_ALLOWED_EMAILS || process.env.ADMIN_ALLOWED_EMAIL || '';
  return raw
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

export function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

export function verifyAdminPassword(candidatePassword) {
  if (typeof candidatePassword !== 'string' || !candidatePassword) {
    return false;
  }

  let expectedHashHex = DEFAULT_PASSWORD_HASH;
  if (process.env.ADMIN_PASSWORD_HASH && /^[a-f0-9]{64}$/i.test(process.env.ADMIN_PASSWORD_HASH.trim())) {
    expectedHashHex = process.env.ADMIN_PASSWORD_HASH.trim().toLowerCase();
  } else if (process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.length > 0) {
    expectedHashHex = sha256Hex(process.env.ADMIN_PASSWORD);
  }

  const candidateHash = Buffer.from(sha256Hex(candidatePassword), 'hex');
  const expectedHash = Buffer.from(expectedHashHex, 'hex');
  if (candidateHash.length !== expectedHash.length) {
    return false;
  }
  return crypto.timingSafeEqual(candidateHash, expectedHash);
}

export function signToken(payload, ttlSeconds) {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const body = Buffer.from(JSON.stringify({ ...payload, exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyToken(token, expectedStage) {
  if (typeof token !== 'string' || !token.includes('.')) {
    return null;
  }
  const [body, sig] = token.split('.');
  if (!body || !sig) {
    return null;
  }

  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    if (expectedStage && parsed.stage !== expectedStage) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function parseCookies(req) {
  const header = req.headers?.cookie || '';
  const cookies = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        cookies[key] = decodeURIComponent(val);
      } catch {
        cookies[key] = val;
      }
    }
  }
  return cookies;
}

export function getAdminSessionFromRequest(req) {
  const cookies = parseCookies(req);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (cookieToken) {
    const session = verifyToken(cookieToken, 'admin_session');
    if (session) return session;
  }

  const authHeader = req.headers?.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    const bearerToken = authHeader.slice(7).trim();
    const session = verifyToken(bearerToken, 'admin_session');
    if (session) return session;
  }

  return null;
}

export function buildSessionCookie(token, req, maxAgeSeconds = 60 * 60 * 12) {
  const isHttps =
    req.headers?.['x-forwarded-proto'] === 'https' ||
    process.env.NODE_ENV === 'production' ||
    Boolean(process.env.VERCEL);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isHttps) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function clearSessionCookie(req) {
  return buildSessionCookie('', req, 0);
}

export async function verifyGoogleIdToken(credential) {
  const clientId = getGoogleClientId();
  if (!clientId) {
    const err = new Error('Google OAuth Client ID is not configured on the server.');
    err.statusCode = 503;
    throw err;
  }

  if (typeof credential !== 'string' || credential.length < 20) {
    const err = new Error('Missing or malformed Google credential.');
    err.statusCode = 400;
    throw err;
  }

  const response = await fetch(
    `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`
  );
  const info = await response.json().catch(() => null);

  if (!response.ok || !info || info.error) {
    const err = new Error(info?.error_description || 'Invalid or expired Google ID token.');
    err.statusCode = 401;
    throw err;
  }

  const validIssuer = info.iss === 'accounts.google.com' || info.iss === 'https://accounts.google.com';
  if (!validIssuer || info.aud !== clientId) {
    const err = new Error('Google token audience or issuer mismatch.');
    err.statusCode = 401;
    throw err;
  }

  const isEmailVerified = info.email_verified === true || info.email_verified === 'true';
  if (!isEmailVerified || !info.email) {
    const err = new Error('Google account email is not verified.');
    err.statusCode = 403;
    throw err;
  }

  const email = String(info.email).toLowerCase();
  const allowedEmails = getAllowedEmails();
  if (allowedEmails.length > 0 && !allowedEmails.includes(email)) {
    const err = new Error(`Access denied for ${email}. Only authorized owner Gmail accounts are permitted.`);
    err.statusCode = 403;
    throw err;
  }

  return {
    email,
    name: info.name || email.split('@')[0],
    picture: info.picture || '',
    sub: info.sub || '',
  };
}

export async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') {
    return req.body;
  }
  if (typeof req.body === 'string') {
    return JSON.parse(req.body || '{}');
  }
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 5 * 1024 * 1024) {
        reject(new Error('Payload too large'));
      }
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(raw || '{}'));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

export function sendJson(res, statusCode, data, extraHeaders = {}) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json');
  for (const [key, value] of Object.entries(extraHeaders)) {
    res.setHeader(key, value);
  }
  res.end(JSON.stringify(data));
}
