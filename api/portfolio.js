import { getAdminSessionFromRequest, readJsonBody, sendJson } from './_lib/auth.js';
import { readPortfolioData, writePortfolioData } from './_lib/portfolioStore.js';

export default async function handler(req, res) {
  if (req.method === 'GET') {
    try {
      const result = await readPortfolioData();
      return sendJson(res, 200, result, { 'Cache-Control': 'no-store, max-age=0' });
    } catch (err) {
      return sendJson(res, 500, { error: err.message || 'Failed to load portfolio data.' });
    }
  }

  if (req.method === 'PUT' || req.method === 'POST') {
    const session = getAdminSessionFromRequest(req);
    if (!session) {
      return sendJson(res, 401, {
        error: 'Unauthorized: 2-step authentication (Google + Password) required.',
      });
    }

    try {
      const body = await readJsonBody(req);
      const payload = body?.portfolio ?? body;
      const result = await writePortfolioData(payload);
      return sendJson(res, 200, result);
    } catch (err) {
      return sendJson(res, err.statusCode || 500, {
        error: err.message || 'Failed to save portfolio data.',
      });
    }
  }

  return sendJson(res, 405, { error: 'Method not allowed' });
}
