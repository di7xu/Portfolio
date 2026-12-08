import { getAdminSessionFromRequest, sendJson } from '../_lib/auth.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  const session = getAdminSessionFromRequest(req);
  if (!session) {
    return sendJson(res, 200, { authenticated: false, user: null });
  }

  return sendJson(res, 200, {
    authenticated: true,
    user: {
      name: 'Dilip Kumar',
      authMethod: session.authMethod || 'Password + Authenticator (TOTP)',
    },
    expiresAt: new Date(session.exp * 1000).toISOString(),
  });
}
