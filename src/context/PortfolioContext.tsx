import { createContext, useCallback, useContext, useEffect, useState, PropsWithChildren } from "react";
import { defaultConfig, PortfolioData } from "../config";

const LOCAL_STORAGE_KEY = "dilip_dynamic_portfolio_v1";

export type StorageMode = "supabase" | "github" | "local-file" | "serverless-readonly" | "browser-cache";

export interface SavePortfolioResult {
  ok: boolean;
  storageMode: StorageMode;
  persistedToServer: boolean;
  updatedAt?: string | null;
  message?: string;
  error?: string;
}

interface PortfolioContextValue {
  portfolio: PortfolioData;
  isLoading: boolean;
  storageMode: StorageMode;
  updatedAt: string | null;
  refreshPortfolio: () => Promise<void>;
  savePortfolio: (nextData: PortfolioData, bearerToken?: string | null) => Promise<SavePortfolioResult>;
  resetPortfolio: (bearerToken?: string | null) => Promise<SavePortfolioResult>;
}

const PortfolioContext = createContext<PortfolioContextValue | undefined>(undefined);

function isValidPortfolioShape(candidate: unknown): candidate is PortfolioData {
  if (!candidate || typeof candidate !== "object") return false;
  const obj = candidate as Record<string, unknown>;
  return Boolean(
    obj.developer &&
      obj.social &&
      obj.about &&
      Array.isArray(obj.experiences) &&
      Array.isArray(obj.projects) &&
      obj.contact &&
      obj.skills
  );
}

function normalizePortfolioData(candidate: PortfolioData): PortfolioData {
  return {
    ...candidate,
    techStack: Array.isArray(candidate.techStack) ? candidate.techStack : defaultConfig.techStack,
  };
}

function readCachedPortfolio(): PortfolioData | null {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return isValidPortfolioShape(parsed) ? normalizePortfolioData(parsed) : null;
  } catch {
    return null;
  }
}

function writeCachedPortfolio(data: PortfolioData) {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
}

export const PortfolioProvider = ({ children }: PropsWithChildren) => {
  const [portfolio, setPortfolio] = useState<PortfolioData>(() => readCachedPortfolio() || defaultConfig);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [storageMode, setStorageMode] = useState<StorageMode>("local-file");
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);

  const refreshPortfolio = useCallback(async () => {
    try {
      const response = await fetch("/api/portfolio", {
        method: "GET",
        credentials: "include",
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const payload = await response.json();
      if (isValidPortfolioShape(payload?.portfolio)) {
        const mode = (payload.storageMode as StorageMode) || "local-file";
        const serverUpdatedAt = payload.updatedAt || null;
        setStorageMode(mode);
        setUpdatedAt(serverUpdatedAt);

        // If running on read-only serverless without DB and no server update exists, keep local browser cache if present
        if (mode === "serverless-readonly" && !serverUpdatedAt) {
          const cached = readCachedPortfolio();
          if (cached) {
            setPortfolio((prev) =>
              JSON.stringify(prev) === JSON.stringify(cached) ? prev : cached
            );
            return;
          }
        }

        const normalized = normalizePortfolioData(payload.portfolio);
        setPortfolio((prev) =>
          JSON.stringify(prev) === JSON.stringify(normalized) ? prev : normalized
        );
        writeCachedPortfolio(normalized);
      }
    } catch {
      const cached = readCachedPortfolio();
      if (cached) {
        setPortfolio(cached);
        setStorageMode("browser-cache");
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshPortfolio();
  }, [refreshPortfolio]);

  const savePortfolio = useCallback(
    async (nextData: PortfolioData, bearerToken?: string | null): Promise<SavePortfolioResult> => {
      try {
        const headers: Record<string, string> = {
          "Content-Type": "application/json",
        };
        if (bearerToken) {
          headers.Authorization = `Bearer ${bearerToken}`;
        }

        const response = await fetch("/api/portfolio", {
          method: "PUT",
          credentials: "include",
          headers,
          body: JSON.stringify({ portfolio: nextData }),
        });

        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
          return {
            ok: false,
            storageMode,
            persistedToServer: false,
            error: payload?.error || `Save failed (HTTP ${response.status})`,
          };
        }

        const savedData = isValidPortfolioShape(payload?.portfolio) ? payload.portfolio : nextData;
        const mode = (payload?.storageMode as StorageMode) || storageMode;
        const nextUpdatedAt = payload?.updatedAt || new Date().toISOString();

        setPortfolio(savedData);
        setStorageMode(mode);
        setUpdatedAt(nextUpdatedAt);
        writeCachedPortfolio(savedData);

        return {
          ok: true,
          storageMode: mode,
          persistedToServer: Boolean(payload?.persistedToServer),
          updatedAt: nextUpdatedAt,
          message: payload?.message,
        };
      } catch (err) {
        return {
          ok: false,
          storageMode,
          persistedToServer: false,
          error: err instanceof Error ? err.message : "Network error while saving portfolio.",
        };
      }
    },
    [storageMode]
  );

  const resetPortfolio = useCallback(
    async (bearerToken?: string | null): Promise<SavePortfolioResult> => {
      const result = await savePortfolio(defaultConfig, bearerToken);
      if (result.ok) {
        try {
          localStorage.removeItem(LOCAL_STORAGE_KEY);
        } catch {
          // Ignore
        }
      }
      return result;
    },
    [savePortfolio]
  );

  return (
    <PortfolioContext.Provider
      value={{
        portfolio,
        isLoading,
        storageMode,
        updatedAt,
        refreshPortfolio,
        savePortfolio,
        resetPortfolio,
      }}
    >
      {children}
    </PortfolioContext.Provider>
  );
};

export function usePortfolio(): PortfolioContextValue {
  const ctx = useContext(PortfolioContext);
  if (!ctx) {
    throw new Error("usePortfolio must be used inside a PortfolioProvider");
  }
  return ctx;
}
