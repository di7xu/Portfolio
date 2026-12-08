import fs from 'fs';
import path from 'path';

const DEFAULT_PORTFOLIO_PATH = path.resolve(process.cwd(), 'src/data/defaultPortfolio.json');
const LOCAL_DATA_PATH = path.resolve(process.cwd(), 'data/portfolio.json');

export function loadDefaultPortfolio() {
  const raw = fs.readFileSync(DEFAULT_PORTFOLIO_PATH, 'utf8');
  return JSON.parse(raw);
}

export function validatePortfolioPayload(candidate) {
  if (!candidate || typeof candidate !== 'object') {
    return { valid: false, error: 'Portfolio payload must be a JSON object.' };
  }
  const requiredKeys = ['developer', 'social', 'about', 'experiences', 'projects', 'contact', 'skills'];
  for (const key of requiredKeys) {
    if (!(key in candidate)) {
      return { valid: false, error: `Missing required section: ${key}` };
    }
  }
  if (!Array.isArray(candidate.projects) || !Array.isArray(candidate.experiences)) {
    return { valid: false, error: 'projects and experiences must be arrays.' };
  }
  return { valid: true };
}

function getSupabaseConfig() {
  const url = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || '').trim();
  const table = (process.env.SUPABASE_PORTFOLIO_TABLE || 'portfolio_config').trim();
  if (url && key) {
    return { url, key, table };
  }
  return null;
}

export function getStorageMode() {
  if (getSupabaseConfig()) return 'supabase';
  if (process.env.VERCEL) return 'serverless-readonly';
  return 'local-file';
}

export async function readPortfolioData() {
  const supabase = getSupabaseConfig();
  if (supabase) {
    try {
      const response = await fetch(
        `${supabase.url}/rest/v1/${encodeURIComponent(supabase.table)}?id=eq.main&select=data,updated_at`,
        {
          headers: {
            apikey: supabase.key,
            Authorization: `Bearer ${supabase.key}`,
          },
        }
      );
      if (response.ok) {
        const rows = await response.json();
        if (Array.isArray(rows) && rows[0]?.data) {
          return {
            portfolio: rows[0].data,
            storageMode: 'supabase',
            updatedAt: rows[0].updated_at || null,
          };
        }
      }
    } catch (err) {
      console.error('Supabase portfolio read fallback:', err);
    }
  }

  try {
    if (fs.existsSync(LOCAL_DATA_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(LOCAL_DATA_PATH, 'utf8'));
      const stats = fs.statSync(LOCAL_DATA_PATH);
      return {
        portfolio: parsed,
        storageMode: process.env.VERCEL ? 'serverless-readonly' : 'local-file',
        updatedAt: stats.mtime.toISOString(),
      };
    }
  } catch (err) {
    console.error('Local portfolio read fallback:', err);
  }

  return {
    portfolio: loadDefaultPortfolio(),
    storageMode: getStorageMode(),
    updatedAt: null,
  };
}

export async function writePortfolioData(portfolioData) {
  const validation = validatePortfolioPayload(portfolioData);
  if (!validation.valid) {
    const err = new Error(validation.error);
    err.statusCode = 400;
    throw err;
  }

  const now = new Date().toISOString();
  const supabase = getSupabaseConfig();

  if (supabase) {
    const response = await fetch(`${supabase.url}/rest/v1/${encodeURIComponent(supabase.table)}`, {
      method: 'POST',
      headers: {
        apikey: supabase.key,
        Authorization: `Bearer ${supabase.key}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=representation',
      },
      body: JSON.stringify({
        id: 'main',
        data: portfolioData,
        updated_at: now,
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      const err = new Error(`Supabase write failed: ${errText}`);
      err.statusCode = 502;
      throw err;
    }

    return {
      portfolio: portfolioData,
      storageMode: 'supabase',
      persistedToServer: true,
      updatedAt: now,
    };
  }

  if (process.env.VERCEL) {
    return {
      portfolio: portfolioData,
      storageMode: 'serverless-readonly',
      persistedToServer: false,
      updatedAt: now,
      message: 'Saved in browser storage. Add SUPABASE_URL & SUPABASE_SERVICE_ROLE_KEY in Vercel to sync globally across devices.',
    };
  }

  fs.mkdirSync(path.dirname(LOCAL_DATA_PATH), { recursive: true });
  fs.writeFileSync(LOCAL_DATA_PATH, JSON.stringify(portfolioData, null, 2), 'utf8');

  return {
    portfolio: portfolioData,
    storageMode: 'local-file',
    persistedToServer: true,
    updatedAt: now,
  };
}
