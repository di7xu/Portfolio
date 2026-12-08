import { readJsonBody, sendJson, signToken, verifyGoogleIdToken } from '../_lib/auth.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  try {
    const body = await readJsonBody(req);
    const user = await verifyGoogleIdToken(body?.credential);
    const step1Token = signToken(
      {
        stage: 'step1',
        email: user.email,
        name: user.name,
        picture: user.picture,
      },
      60 * 10
    );

    return sendJson(res, 200, {
      step1Verified: true,
      step1Token,
      user: {
        email: user.email,
        name: user.name,
        picture: user.picture,
      },
    });
  } catch (err) {
    return sendJson(res, err.statusCode || 401, {
      error: err.message || 'Google authentication failed.',
    });
  }
}
