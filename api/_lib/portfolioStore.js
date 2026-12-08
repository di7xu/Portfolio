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

function getGithubConfig() {
  const token = (process.env.GITHUB_TOKEN || process.env.GITHUB_PORTFOLIO_TOKEN || '').trim();
  if (!token) return null;
  const repo = (process.env.GITHUB_REPO || process.env.GITHUB_PORTFOLIO_REPO || 'di7xu/Portfolio').trim();
  const branch = (process.env.GITHUB_BRANCH || 'main').trim();
  const filePath = (process.env.GITHUB_PORTFOLIO_PATH || 'data/portfolio.json').trim().replace(/^\/+/, '');
  return { token, repo, branch, filePath };
}

export function getStorageMode() {
  if (getSupabaseConfig()) return 'supabase';
  if (getGithubConfig()) return 'github';
  if (process.env.VERCEL) return 'serverless-readonly';
  return 'local-file';
}

function githubHeaders(token) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Dilip-Portfolio-CMS',
    'X-GitHub-Api-Version': '2022-11-28',
  };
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

  const github = getGithubConfig();
  if (github) {
    try {
      const apiUrl = `https://api.github.com/repos/${github.repo}/contents/${github.filePath}?ref=${encodeURIComponent(github.branch)}`;
      const response = await fetch(apiUrl, {
        headers: {
          ...githubHeaders(github.token),
          Accept: 'application/vnd.github.raw+json',
        },
        cache: 'no-store',
      });
      if (response.ok) {
        const rawText = await response.text();
        let parsed = JSON.parse(rawText);
        if (parsed && typeof parsed.content === 'string' && !parsed.developer) {
          parsed = JSON.parse(Buffer.from(parsed.content, 'base64').toString('utf8'));
        }
        if (parsed && parsed.developer) {
          return {
            portfolio: parsed,
            storageMode: 'github',
            updatedAt: new Date().toISOString(),
          };
        }
      } else if (response.status === 404) {
        return {
          portfolio: loadDefaultPortfolio(),
          storageMode: 'github',
          updatedAt: null,
        };
      }
    } catch (err) {
      console.error('GitHub portfolio read fallback:', err);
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

  const github = getGithubConfig();
  if (github) {
    const baseUrl = `https://api.github.com/repos/${github.repo}/contents/${github.filePath}`;

    let existingSha;
    const headRes = await fetch(`${baseUrl}?ref=${encodeURIComponent(github.branch)}`, {
      headers: githubHeaders(github.token),
      cache: 'no-store',
    });
    if (headRes.ok) {
      const existing = await headRes.json();
      existingSha = existing?.sha;
    } else if (headRes.status !== 404) {
      const errText = await headRes.text();
      const err = new Error(`GitHub lookup failed (${headRes.status}): ${errText}`);
      err.statusCode = 502;
      throw err;
    }

    const encodedContent = Buffer.from(JSON.stringify(portfolioData, null, 2), 'utf8').toString('base64');
    const commitRes = await fetch(baseUrl, {
      method: 'PUT',
      headers: {
        ...githubHeaders(github.token),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        message: 'Update portfolio content via Admin Panel [skip ci]',
        content: encodedContent,
        branch: github.branch,
        ...(existingSha ? { sha: existingSha } : {}),
      }),
    });

    if (!commitRes.ok) {
      const errText = await commitRes.text();
      const err = new Error(`GitHub auto-upload failed (${commitRes.status}): ${errText}`);
      err.statusCode = 502;
      throw err;
    }

    return {
      portfolio: portfolioData,
      storageMode: 'github',
      persistedToServer: true,
      updatedAt: now,
      message: `Saved & auto-uploaded to GitHub (${github.repo}/${github.filePath})!`,
    };
  }

  if (process.env.VERCEL) {
    return {
      portfolio: portfolioData,
      storageMode: 'serverless-readonly',
      persistedToServer: false,
      updatedAt: now,
      message:
        'Saved in browser storage only. Add GITHUB_TOKEN (or SUPABASE_URL & SUPABASE_SERVICE_ROLE_KEY) in Vercel to sync globally.',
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
