import { getAllowedEmails, getGoogleClientId, sendJson } from '../_lib/auth.js';
import { getStorageMode } from '../_lib/portfolioStore.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  return sendJson(res, 200, {
    googleClientId: getGoogleClientId(),
    emailRestricted: getAllowedEmails().length > 0,
    storageMode: getStorageMode(),
  });
}
