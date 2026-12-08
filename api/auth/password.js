import { readJsonBody, sendJson, signToken, verifyAdminPassword } from '../_lib/auth.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  try {
    const body = await readJsonBody(req);
    if (!verifyAdminPassword(body?.password)) {
      return sendJson(res, 401, {
        error: 'Incorrect admin password. Access denied.',
      });
    }

    const step1Token = signToken(
      {
        stage: 'step1_password',
        role: 'owner',
      },
      60 * 10
    );

    return sendJson(res, 200, {
      step1Verified: true,
      step1Token,
    });
  } catch (err) {
    return sendJson(res, err.statusCode || 400, {
      error: err.message || 'Password verification failed.',
    });
  }
}
