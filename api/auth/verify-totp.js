import {
  clearSessionCookie,
  readJsonBody,
  sendJson,
  signToken,
  verifyToken,
  verifyTotpCode,
} from '../_lib/auth.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  try {
    const body = await readJsonBody(req);
    const step1 = verifyToken(body?.step1Token, 'step1_password');
    if (!step1) {
      return sendJson(res, 401, {
        error: 'Step 1 (Password) expired or missing. Please verify your password again.',
      });
    }

    if (!verifyTotpCode(body?.code)) {
      return sendJson(res, 401, {
        error: 'Invalid or expired 6-digit Authenticator code. Please try the current code.',
      });
    }

    // Short-lived (30 min) in-memory token only — never persisted in a long-lived cookie
    const ttlSeconds = 60 * 30;
    const sessionToken = signToken(
      {
        stage: 'admin_session',
        role: 'owner',
        authMethod: 'Password + Authenticator',
      },
      ttlSeconds
    );

    res.setHeader('Set-Cookie', clearSessionCookie(req));

    return sendJson(res, 200, {
      authenticated: true,
      token: sessionToken,
      expiresAt: new Date(Date.now() + ttlSeconds * 1000).toISOString(),
      user: {
        name: 'Dilip Kumar',
        authMethod: 'Password + Authenticator',
      },
    });
  } catch (err) {
    return sendJson(res, err.statusCode || 400, {
      error: err.message || 'Authenticator verification failed.',
    });
  }
}
