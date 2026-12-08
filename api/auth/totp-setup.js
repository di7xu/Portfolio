import { getAdminSessionFromRequest, getOtpAuthUri, getTotpSecretBase32, sendJson } from '../_lib/auth.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  const session = getAdminSessionFromRequest(req);
  if (!session) {
    return sendJson(res, 401, { error: 'Unauthorized: 2-step authentication required.' });
  }

  return sendJson(res, 200, {
    issuer: 'DilipPortfolio',
    account: 'DilipKumar',
    secretBase32: getTotpSecretBase32(),
    otpauthUri: getOtpAuthUri('DilipKumar'),
  });
}
