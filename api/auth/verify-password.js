import {
  buildSessionCookie,
  readJsonBody,
  sendJson,
  signToken,
  verifyAdminPassword,
  verifyToken,
} from '../_lib/auth.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  try {
    const body = await readJsonBody(req);
    const step1 = verifyToken(body?.step1Token, 'step1');
    if (!step1) {
      return sendJson(res, 401, {
        error: 'Step 1 (Google Authentication) expired or missing. Please sign in with Google again.',
      });
    }

    if (!verifyAdminPassword(body?.password)) {
      return sendJson(res, 401, {
        error: 'Incorrect secondary password. Access denied.',
      });
    }

    const ttlSeconds = 60 * 60 * 12;
    const sessionToken = signToken(
      {
        stage: 'admin_session',
        email: step1.email,
        name: step1.name,
        picture: step1.picture,
      },
      ttlSeconds
    );

    res.setHeader('Set-Cookie', buildSessionCookie(sessionToken, req, ttlSeconds));

    return sendJson(res, 200, {
      authenticated: true,
      token: sessionToken,
      expiresAt: new Date(Date.now() + ttlSeconds * 1000).toISOString(),
      user: {
        email: step1.email,
        name: step1.name,
        picture: step1.picture,
      },
    });
  } catch (err) {
    return sendJson(res, err.statusCode || 400, {
      error: err.message || 'Password verification failed.',
    });
  }
}
