import crypto from 'crypto';

// SHA-256 digest of the default secondary password (never stored in plaintext in frontend)
const DEFAULT_PASSWORD_HASH = '4fa83e1e46528a4f6bf03c6f90babcce55ae1789b315a7dd5c4d8770540e26f8';
export const SESSION_COOKIE_NAME = 'portfolio_admin_session';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buffer) {
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < buffer.length; i++) {
    value = (value << 8) | buffer[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(base32) {
  const cleaned = String(base32 || '')
    .toUpperCase()
    .replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (let i = 0; i < cleaned.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function getTotpSecretBase32() {
  const envSecret = (process.env.ADMIN_TOTP_SECRET || '').trim().toUpperCase().replace(/[^A-Z2-7]/g, '');
  if (envSecret.length >= 16) {
    return envSecret;
  }
  const derived = crypto
    .createHash('sha256')
    .update(`${DEFAULT_PASSWORD_HASH}:dilip-portfolio-totp-v1`)
    .digest()
    .subarray(0, 20);
  return base32Encode(derived);
}

export function getOtpAuthUri(accountName = 'DilipKumar') {
  const issuer = 'DilipPortfolio';
  const secret = getTotpSecretBase32();
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(accountName)}`;
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

export function generateTotpCode(counterStep) {
  const secretBytes = base32Decode(getTotpSecretBase32());
  const counterBuf = Buffer.alloc(8);
  const high = Math.floor(counterStep / 0x100000000);
  const low = counterStep >>> 0;
  counterBuf.writeUInt32BE(high, 0);
  counterBuf.writeUInt32BE(low, 4);

  const hmac = crypto.createHmac('sha1', secretBytes).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  return String(binary % 1000000).padStart(6, '0');
}

export function verifyTotpCode(candidateCode, windowSteps = 1) {
  const cleaned = String(candidateCode || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleaned)) {
    return false;
  }
  const currentStep = Math.floor(Date.now() / 1000 / 30);
  const candidateBuf = Buffer.from(cleaned);

  for (let delta = -windowSteps; delta <= windowSteps; delta++) {
    const expected = generateTotpCode(currentStep + delta);
    const expectedBuf = Buffer.from(expected);
    if (candidateBuf.length === expectedBuf.length && crypto.timingSafeEqual(candidateBuf, expectedBuf)) {
      return true;
    }
  }
  return false;
}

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
