import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ExperienceItem, PortfolioData, ProjectItem, defaultConfig } from "../config";
import { StorageMode, usePortfolio } from "../context/PortfolioContext";
import "./Admin.css";

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (options: {
            client_id: string;
            callback: (response: { credential?: string }) => void;
          }) => void;
          renderButton: (
            element: HTMLElement,
            options: {
              theme?: "outline" | "filled_blue" | "filled_black";
              size?: "large" | "medium" | "small";
              width?: number | string;
              text?: string;
            }
          ) => void;
        };
      };
    };
  }
}

interface VerifiedUser {
  email: string;
  name: string;
  picture?: string;
}

interface AuthConfigResponse {
  googleClientId: string;
  emailRestricted: boolean;
  storageMode: StorageMode;
}

type AdminTab = "projects" | "profile" | "about" | "skills" | "career" | "contact";

interface ConfirmState {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
}

function clonePortfolio(data: PortfolioData): PortfolioData {
  return JSON.parse(JSON.stringify(data)) as PortfolioData;
}

function getStorageLabel(mode: StorageMode): string {
  if (mode === "supabase") return "Cloud Sync (Supabase)";
  if (mode === "local-file") return "Server Storage (data/portfolio.json)";
  if (mode === "serverless-readonly") return "Browser Cache (Read-only Serverless)";
  return "Browser Cache";
}

const Admin = () => {
  const { portfolio, storageMode, savePortfolio, resetPortfolio } = usePortfolio();

  const [authLoading, setAuthLoading] = useState(true);
  const [authConfig, setAuthConfig] = useState<AuthConfigResponse>({
    googleClientId: (import.meta.env.VITE_GOOGLE_CLIENT_ID || "").trim(),
    emailRestricted: false,
    storageMode,
  });

  const [authenticated, setAuthenticated] = useState(false);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [verifiedUser, setVerifiedUser] = useState<VerifiedUser | null>(null);
  const [step1Token, setStep1Token] = useState<string | null>(null);

  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState("");
  const [authBusy, setAuthBusy] = useState(false);

  const [draft, setDraft] = useState<PortfolioData>(() => clonePortfolio(portfolio));
  const [activeTab, setActiveTab] = useState<AdminTab>("projects");
  const [saveStatus, setSaveStatus] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const [githubRepoName, setGithubRepoName] = useState("");
  const [githubFetching, setGithubFetching] = useState(false);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);

  const googleBtnRef = useRef<HTMLDivElement | null>(null);
  const confirmDialogRef = useRef<HTMLDialogElement | null>(null);

  const hasUnsavedChanges = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(portfolio),
    [draft, portfolio]
  );

  useEffect(() => {
    document.title = "Portfolio Manager | Dilip Kumar";
  }, []);

  useEffect(() => {
    if (!hasUnsavedChanges) {
      setDraft(clonePortfolio(portfolio));
    }
  }, [portfolio, hasUnsavedChanges]);

  // Check existing session and Google Auth config
  useEffect(() => {
    let cancelled = false;
    async function initAuth() {
      try {
        const [cfgRes, sessRes] = await Promise.all([
          fetch("/api/auth/config", { credentials: "include" }),
          fetch("/api/auth/session", { credentials: "include" }),
        ]);

        if (!cancelled && cfgRes.ok) {
          const cfg = (await cfgRes.json()) as AuthConfigResponse;
          setAuthConfig((prev) => ({
            ...prev,
            ...cfg,
            googleClientId: cfg.googleClientId || prev.googleClientId,
          }));
        }

        if (!cancelled && sessRes.ok) {
          const sess = await sessRes.json();
          if (sess?.authenticated && sess?.user) {
            setAuthenticated(true);
            setVerifiedUser(sess.user);
          }
        }
      } catch {
        // Ignore network initialization failure; UI shows retry/setup state
      } finally {
        if (!cancelled) setAuthLoading(false);
      }
    }
    void initAuth();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleGoogleCredential = useCallback(async (credential?: string) => {
    if (!credential) {
      setAuthError("Google sign-in did not return an ID token. Please try again.");
      return;
    }
    setAuthBusy(true);
    setAuthError("");
    try {
      const response = await fetch("/api/auth/google", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ credential }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data?.step1Verified) {
        setAuthError(data?.error || "Google authentication failed.");
        return;
      }
      setStep1Token(data.step1Token);
      setVerifiedUser(data.user);
      setPassword("");
    } catch {
      setAuthError("Network error verifying Google account.");
    } finally {
      setAuthBusy(false);
    }
  }, []);

  // Load Google Identity Services script and render Step 1 button
  useEffect(() => {
    if (authLoading || authenticated || step1Token || !authConfig.googleClientId) {
      return;
    }

    const renderGoogleButton = () => {
      if (!window.google?.accounts?.id || !googleBtnRef.current) return;
      googleBtnRef.current.innerHTML = "";
      window.google.accounts.id.initialize({
        client_id: authConfig.googleClientId,
        callback: (res) => {
          void handleGoogleCredential(res.credential);
        },
      });
      window.google.accounts.id.renderButton(googleBtnRef.current, {
        theme: "filled_black",
        size: "large",
        width: 300,
        text: "continue_with",
      });
    };

    if (window.google?.accounts?.id) {
      renderGoogleButton();
      return;
    }

    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]'
    );
    if (existingScript) {
      existingScript.addEventListener("load", renderGoogleButton);
      return () => existingScript.removeEventListener("load", renderGoogleButton);
    }

    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = renderGoogleButton;
    document.head.appendChild(script);

    return () => {
      script.onload = null;
    };
  }, [authLoading, authenticated, step1Token, authConfig.googleClientId, handleGoogleCredential]);

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!step1Token || !password) return;

    setAuthBusy(true);
    setAuthError("");
    try {
      const response = await fetch("/api/auth/verify-password", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ step1Token, password }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data?.authenticated) {
        setAuthError(data?.error || "Secondary password verification failed.");
        return;
      }
      setAuthenticated(true);
      setSessionToken(data.token || null);
      setVerifiedUser(data.user || verifiedUser);
      setPassword("");
      setDraft(clonePortfolio(portfolio));
    } catch {
      setAuthError("Network error verifying secondary password.");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST", credentials: "include" }).catch(() => {});
    setAuthenticated(false);
    setSessionToken(null);
    setStep1Token(null);
    setVerifiedUser(null);
    setPassword("");
    setSaveStatus(null);
  };

  const openConfirmDialog = (nextConfirm: ConfirmState) => {
    setConfirmState(nextConfirm);
    queueMicrotask(() => {
      confirmDialogRef.current?.showModal();
    });
  };

  const handleDialogClose = () => {
    const dialog = confirmDialogRef.current;
    if (dialog) {
      if (dialog.returnValue === "confirm" && confirmState) {
        confirmState.onConfirm();
      }
      dialog.returnValue = "";
    }
    setConfirmState(null);
  };

  const handleSaveAll = async () => {
    setIsSaving(true);
    setSaveStatus(null);
    const result = await savePortfolio(draft, sessionToken);
    setIsSaving(false);
    if (!result.ok) {
      setSaveStatus({ type: "error", text: result.error || "Failed to save changes." });
      return;
    }
    setSaveStatus({
      type: "success",
      text:
        result.message ||
        `Portfolio updated! Saved via ${getStorageLabel(result.storageMode)}.`,
    });
  };

  const handleProjectChange = (index: number, field: keyof ProjectItem, value: string) => {
    setDraft((prev) => {
      const projects = [...prev.projects];
      projects[index] = { ...projects[index], [field]: value };
      return { ...prev, projects };
    });
  };

  const handleProjectImageUpload = (index: number, e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        handleProjectChange(index, "image", reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleAddProject = () => {
    const nextId = draft.projects.reduce((maxId, item) => Math.max(maxId, Number(item.id) || 0), 0) + 1;
    const blankProject: ProjectItem = {
      id: nextId,
      title: "New Project",
      category: "Web / Full-Stack",
      technologies: "React, TypeScript, Node.js",
      image: "/images/placeholder.webp",
      description: "Describe what this project does and the problem it solves.",
      link: "",
      githubUrl: `https://github.com/${draft.social.github || "di7xu"}`,
    };
    setDraft((prev) => ({
      ...prev,
      projects: [blankProject, ...prev.projects],
    }));
  };

  const handleMoveProject = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= draft.projects.length) return;
    setDraft((prev) => {
      const projects = [...prev.projects];
      [projects[index], projects[target]] = [projects[target], projects[index]];
      return { ...prev, projects };
    });
  };

  const handleImportFromGithub = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = githubRepoName.trim().replace(/^https?:\/\/github\.com\//i, "").replace(/\/+$/, "");
    if (!cleaned) return;
    const repoPath = cleaned.includes("/") ? cleaned : `${draft.social.github || "di7xu"}/${cleaned}`;

    setGithubFetching(true);
    setSaveStatus(null);
    try {
      const response = await fetch(`https://api.github.com/repos/${repoPath}`);
      if (!response.ok) {
        throw new Error(`Repository "${repoPath}" not found on GitHub.`);
      }
      const repo = await response.json();
      const nextId = draft.projects.reduce((maxId, item) => Math.max(maxId, Number(item.id) || 0), 0) + 1;
      const imported: ProjectItem = {
        id: nextId,
        title: repo.name || "Imported Project",
        category: repo.language ? `${repo.language} Project` : "Software Project",
        technologies: [repo.language, ...(Array.isArray(repo.topics) ? repo.topics.slice(0, 4) : [])]
          .filter(Boolean)
          .join(", ") || "TypeScript, GitHub",
        image: "/images/placeholder.webp",
        description: repo.description || `Project imported from ${repo.full_name}`,
        link: repo.homepage || "",
        githubUrl: repo.html_url || `https://github.com/${repoPath}`,
      };
      setDraft((prev) => ({
        ...prev,
        projects: [imported, ...prev.projects],
      }));
      setGithubRepoName("");
      setSaveStatus({
        type: "success",
        text: `Imported "${imported.title}" from GitHub. Review details and click "Save All Changes".`,
      });
    } catch (err) {
      setSaveStatus({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to fetch repository from GitHub.",
      });
    } finally {
      setGithubFetching(false);
    }
  };

  const handleExperienceChange = (index: number, field: keyof ExperienceItem, value: string) => {
    setDraft((prev) => {
      const experiences = [...prev.experiences];
      const current = experiences[index];
      if (field === "responsibilities") {
        experiences[index] = {
          ...current,
          responsibilities: value.split("\n").map((s) => s.trim()).filter(Boolean),
        };
      } else if (field === "technologies") {
        experiences[index] = {
          ...current,
          technologies: value.split(",").map((s) => s.trim()).filter(Boolean),
        };
      } else {
        experiences[index] = { ...current, [field]: value };
      }
      return { ...prev, experiences };
    });
  };

  const handleAddExperience = () => {
    const blankExp: ExperienceItem = {
      position: "New Role / Education",
      company: "Organization / Institute",
      period: "2026 - Present",
      location: draft.social.location || "Patna, India",
      description: "Summary of work or studies.",
      responsibilities: ["Key responsibility or milestone"],
      technologies: ["Python", "TypeScript"],
    };
    setDraft((prev) => ({
      ...prev,
      experiences: [blankExp, ...prev.experiences],
    }));
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(draft, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `portfolio-backup-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || ""));
        if (!parsed?.developer || !Array.isArray(parsed?.projects)) {
          throw new Error("Invalid portfolio JSON structure.");
        }
        setDraft(parsed as PortfolioData);
        setSaveStatus({
          type: "success",
          text: 'JSON loaded into draft. Click "Save All Changes" to publish.',
        });
      } catch (err) {
        setSaveStatus({
          type: "error",
          text: err instanceof Error ? err.message : "Could not parse JSON file.",
        });
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="admin-page">
      <header className="admin-topbar">
        <div className="admin-brand">
          <Link to="/" className="admin-back-link">
            ← Back to Portfolio
          </Link>
          <div className="admin-title-group">
            <h1>
              Portfolio <span>Manager</span>
            </h1>
            <p className="admin-subtitle">
              2-Step Verified Dynamic Content & Project Studio
            </p>
          </div>
        </div>

        {authenticated && (
          <div className="admin-topbar-actions">
            <span className={`admin-badge ${storageMode === "serverless-readonly" ? "warn" : ""}`}>
              {getStorageLabel(storageMode)}
            </span>
            {verifiedUser && (
              <span className="admin-badge">{verifiedUser.email}</span>
            )}
            <button type="button" className="admin-btn small" onClick={handleLogout}>
              Sign Out
            </button>
          </div>
        )}
      </header>

      {authLoading ? (
        <main className="admin-auth-shell">
          <p className="admin-auth-desc">Checking verification session…</p>
        </main>
      ) : !authenticated ? (
        <main className="admin-auth-shell">
          <nav aria-label="Verification progress">
            <ol className="admin-progress-list">
              <li
                className={`admin-progress-step ${step1Token ? "done" : "active"}`}
                aria-current={!step1Token ? "step" : undefined}
              >
                <span className="admin-step-num">{step1Token ? "✓" : "1"}</span>
                <span>Google Auth</span>
              </li>
              <li
                className={`admin-progress-step ${step1Token ? "active" : ""}`}
                aria-current={step1Token ? "step" : undefined}
              >
                <span className="admin-step-num">2</span>
                <span>Password Verify</span>
              </li>
            </ol>
          </nav>

          {authError && (
            <div className="admin-alert error" role="alert">
              {authError}
            </div>
          )}

          {!step1Token ? (
            <section aria-labelledby="step1-heading">
              <h2 id="step1-heading" className="admin-auth-heading">
                Step 1: Google Authentication
              </h2>
              <p className="admin-auth-desc">
                Verify your Google account first to unlock Step 2 secondary password verification.
              </p>

              {authConfig.googleClientId ? (
                <div className="google-signin-box">
                  <div ref={googleBtnRef} />
                  {authBusy && <span className="admin-hint">Verifying Google token…</span>}
                  {!authConfig.emailRestricted && (
                    <p className="admin-hint" style={{ textAlign: "center", margin: 0 }}>
                      Tip: Set <code>ADMIN_ALLOWED_EMAILS</code> in environment variables to restrict Step 1 to your Gmail only.
                    </p>
                  )}
                </div>
              ) : (
                <div className="admin-setup-note">
                  <strong>Google OAuth Client ID required:</strong>
                  <br />
                  Add <code>VITE_GOOGLE_CLIENT_ID</code> and <code>GOOGLE_CLIENT_ID</code> (plus{" "}
                  <code>ADMIN_ALLOWED_EMAILS</code>) in your <code>.env</code> / Vercel Environment
                  Variables to enable Step 1 Google Sign-In.
                </div>
              )}
            </section>
          ) : (
            <section aria-labelledby="step2-heading">
              <div className="verified-google-pill">
                <div className="verified-google-user">
                  {verifiedUser?.picture && (
                    <img src={verifiedUser.picture} alt={verifiedUser.name} />
                  )}
                  <div>
                    <strong>{verifiedUser?.name}</strong>
                    <span>{verifiedUser?.email}</span>
                  </div>
                </div>
                <button
                  type="button"
                  className="admin-btn small"
                  onClick={() => {
                    setStep1Token(null);
                    setVerifiedUser(null);
                    setAuthError("");
                  }}
                >
                  Switch
                </button>
              </div>

              <h2 id="step2-heading" className="admin-auth-heading">
                Step 2: Secondary Password
              </h2>
              <p className="admin-auth-desc">
                Google account verified. Enter your portfolio manager password to unlock editing.
              </p>

              <form onSubmit={handlePasswordSubmit}>
                <div className="admin-field">
                  <label htmlFor="admin-password">Admin Password</label>
                  <span id="admin-password-hint" className="admin-hint">
                    Enter your secondary verification password.
                  </span>
                  <div className="password-input-wrap">
                    <input
                      id="admin-password"
                      name="password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="current-password"
                      aria-describedby="admin-password-hint"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      autoFocus
                    />
                    <button
                      type="button"
                      className="password-toggle-btn"
                      aria-pressed={showPassword}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      onClick={() => setShowPassword((prev) => !prev)}
                    >
                      {showPassword ? "Hide" : "Show"}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  className="admin-btn primary"
                  style={{ width: "100%" }}
                  disabled={authBusy}
                >
                  {authBusy ? "Verifying…" : "Verify & Open Portfolio Manager"}
                </button>
              </form>
            </section>
          )}
        </main>
      ) : (
        <main className="admin-workspace">
          {saveStatus && (
            <div
              className={`admin-alert ${saveStatus.type}`}
              role={saveStatus.type === "error" ? "alert" : "status"}
              aria-live="polite"
            >
              {saveStatus.text}
            </div>
          )}

          <div className="admin-tabs" role="tablist" aria-label="Portfolio sections">
            {(
              [
                ["projects", `Projects (${draft.projects.length})`],
                ["profile", "Profile & Hero"],
                ["about", "About & Media"],
                ["skills", "Skills (What I Do)"],
                ["career", `Career (${draft.experiences.length})`],
                ["contact", "Contact & Backup"],
              ] as Array<[AdminTab, string]>
            ).map(([tabKey, label]) => (
              <button
                key={tabKey}
                type="button"
                role="tab"
                id={`tab-${tabKey}`}
                aria-selected={activeTab === tabKey}
                aria-controls={`panel-${tabKey}`}
                className="admin-tab"
                onClick={() => setActiveTab(tabKey)}
              >
                {label}
              </button>
            ))}
          </div>

          {activeTab === "projects" && (
            <section
              id="panel-projects"
              role="tabpanel"
              aria-labelledby="tab-projects"
              className="admin-panel"
            >
              <div className="admin-panel-header">
                <div>
                  <h2>Manage Projects</h2>
                  <p className="admin-subtitle">
                    Top 5 projects appear in the Home "My Work" slider; all projects appear on{" "}
                    <Link to="/myworks" style={{ color: "#c2a4ff", textDecoration: "underline" }}>
                      /myworks
                    </Link>
                    .
                  </p>
                </div>
                <button type="button" className="admin-btn primary" onClick={handleAddProject}>
                  + Add New Project
                </button>
              </div>

              <form className="admin-github-import" onSubmit={handleImportFromGithub}>
                <div className="admin-field">
                  <label htmlFor="gh-repo-import">Quick Import from GitHub (di7xu)</label>
                  <input
                    id="gh-repo-import"
                    type="text"
                    placeholder="e.g. FastPrint or owner/repo"
                    value={githubRepoName}
                    onChange={(e) => setGithubRepoName(e.target.value)}
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                  />
                </div>
                <button type="submit" className="admin-btn" disabled={githubFetching}>
                  {githubFetching ? "Fetching…" : "Fetch GitHub Repo"}
                </button>
              </form>

              <div className="admin-card-list">
                {draft.projects.map((project, index) => (
                  <article
                    key={`${project.id}-${index}`}
                    className={`admin-item-card ${index < 5 ? "featured" : ""}`}
                  >
                    <div className="admin-item-head">
                      <div className="admin-item-title-row">
                        <strong>
                          #{index + 1} — {project.title || "Untitled"}
                        </strong>
                        {index < 5 && <span className="admin-badge">Home Featured</span>}
                      </div>
                      <div className="admin-item-actions">
                        <button
                          type="button"
                          className="admin-btn small"
                          disabled={index === 0}
                          onClick={() => handleMoveProject(index, -1)}
                        >
                          ↑ Move Up
                        </button>
                        <button
                          type="button"
                          className="admin-btn small"
                          disabled={index === draft.projects.length - 1}
                          onClick={() => handleMoveProject(index, 1)}
                        >
                          ↓ Move Down
                        </button>
                        <button
                          type="button"
                          className="admin-btn small danger"
                          onClick={() =>
                            openConfirmDialog({
                              title: `Delete "${project.title}"?`,
                              message:
                                "This removes the project from your draft. You will still need to click Save All Changes to publish.",
                              confirmLabel: "Delete Project",
                              onConfirm: () => {
                                setDraft((prev) => ({
                                  ...prev,
                                  projects: prev.projects.filter((_, i) => i !== index),
                                }));
                              },
                            })
                          }
                        >
                          Delete
                        </button>
                      </div>
                    </div>

                    <div className="admin-grid-2">
                      <div className="admin-field">
                        <label htmlFor={`proj-title-${index}`}>Project Title</label>
                        <input
                          id={`proj-title-${index}`}
                          value={project.title}
                          onChange={(e) => handleProjectChange(index, "title", e.target.value)}
                        />
                      </div>
                      <div className="admin-field">
                        <label htmlFor={`proj-cat-${index}`}>Category</label>
                        <input
                          id={`proj-cat-${index}`}
                          value={project.category}
                          onChange={(e) => handleProjectChange(index, "category", e.target.value)}
                        />
                      </div>
                    </div>

                    <div className="admin-field">
                      <label htmlFor={`proj-tech-${index}`}>Technologies / Tools</label>
                      <input
                        id={`proj-tech-${index}`}
                        value={project.technologies}
                        onChange={(e) => handleProjectChange(index, "technologies", e.target.value)}
                      />
                    </div>

                    <div className="admin-field">
                      <label htmlFor={`proj-desc-${index}`}>Description</label>
                      <textarea
                        id={`proj-desc-${index}`}
                        value={project.description}
                        onChange={(e) => handleProjectChange(index, "description", e.target.value)}
                      />
                    </div>

                    <div className="admin-grid-2">
                      <div className="admin-field">
                        <label htmlFor={`proj-link-${index}`}>Live Demo URL (optional)</label>
                        <input
                          id={`proj-link-${index}`}
                          type="url"
                          value={project.link || ""}
                          onChange={(e) => handleProjectChange(index, "link", e.target.value)}
                          autoCorrect="off"
                          autoCapitalize="none"
                          spellCheck={false}
                        />
                      </div>
                      <div className="admin-field">
                        <label htmlFor={`proj-gh-${index}`}>GitHub URL (optional)</label>
                        <input
                          id={`proj-gh-${index}`}
                          type="url"
                          value={project.githubUrl || ""}
                          onChange={(e) => handleProjectChange(index, "githubUrl", e.target.value)}
                          autoCorrect="off"
                          autoCapitalize="none"
                          spellCheck={false}
                        />
                      </div>
                      <div className="admin-field">
                        <label htmlFor={`proj-dl-${index}`}>Download URL (APK / Installer)</label>
                        <input
                          id={`proj-dl-${index}`}
                          type="url"
                          value={project.downloadUrl || ""}
                          onChange={(e) => handleProjectChange(index, "downloadUrl", e.target.value)}
                          autoCorrect="off"
                          autoCapitalize="none"
                          spellCheck={false}
                        />
                      </div>
                      <div className="admin-field">
                        <label htmlFor={`proj-dllabel-${index}`}>Download Button Label</label>
                        <input
                          id={`proj-dllabel-${index}`}
                          value={project.downloadLabel || ""}
                          placeholder="e.g. Download APK (v1.0)"
                          onChange={(e) => handleProjectChange(index, "downloadLabel", e.target.value)}
                        />
                      </div>
                    </div>

                    <div className="admin-field" style={{ marginBottom: 0 }}>
                      <label htmlFor={`proj-img-${index}`}>Thumbnail Image Path or URL</label>
                      <div className="admin-image-preview-row">
                        <img
                          src={project.image || "/images/placeholder.webp"}
                          alt={project.title}
                          className="admin-image-thumb"
                        />
                        <div style={{ flex: "1 1 240px" }}>
                          <input
                            id={`proj-img-${index}`}
                            value={project.image}
                            onChange={(e) => handleProjectChange(index, "image", e.target.value)}
                            autoCorrect="off"
                            autoCapitalize="none"
                            spellCheck={false}
                          />
                        </div>
                        <label className="admin-file-label">
                          Upload Image
                          <input
                            type="file"
                            accept="image/*"
                            className="admin-file-input-hidden"
                            onChange={(e) => handleProjectImageUpload(index, e)}
                          />
                        </label>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}

          {activeTab === "profile" && (
            <section
              id="panel-profile"
              role="tabpanel"
              aria-labelledby="tab-profile"
              className="admin-panel"
            >
              <div className="admin-panel-header">
                <h2>Profile & Hero Section</h2>
              </div>
              <div className="admin-grid-2">
                <div className="admin-field">
                  <label htmlFor="dev-name">Short Name</label>
                  <input
                    id="dev-name"
                    value={draft.developer.name}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        developer: { ...prev.developer, name: e.target.value },
                      }))
                    }
                  />
                </div>
                <div className="admin-field">
                  <label htmlFor="dev-fullname">Full Name</label>
                  <input
                    id="dev-fullname"
                    value={draft.developer.fullName}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        developer: { ...prev.developer, fullName: e.target.value },
                      }))
                    }
                  />
                </div>
                <div className="admin-field">
                  <label htmlFor="dev-hero1">Hero Role Line 1</label>
                  <input
                    id="dev-hero1"
                    value={draft.developer.heroRolePrimary || ""}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        developer: { ...prev.developer, heroRolePrimary: e.target.value },
                      }))
                    }
                  />
                </div>
                <div className="admin-field">
                  <label htmlFor="dev-hero2">Hero Role Line 2</label>
                  <input
                    id="dev-hero2"
                    value={draft.developer.heroRoleSecondary || ""}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        developer: { ...prev.developer, heroRoleSecondary: e.target.value },
                      }))
                    }
                  />
                </div>
                <div className="admin-field">
                  <label htmlFor="social-location">Location</label>
                  <input
                    id="social-location"
                    value={draft.social.location}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        social: { ...prev.social, location: e.target.value },
                      }))
                    }
                  />
                </div>
                <div className="admin-field">
                  <label htmlFor="social-gh-handle">GitHub Username</label>
                  <input
                    id="social-gh-handle"
                    value={draft.social.github}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        social: { ...prev.social, github: e.target.value },
                      }))
                    }
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                  />
                </div>
              </div>
              <div className="admin-field">
                <label htmlFor="dev-title">Headline / Tagline</label>
                <input
                  id="dev-title"
                  value={draft.developer.title}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      developer: { ...prev.developer, title: e.target.value },
                    }))
                  }
                />
              </div>
              <div className="admin-field" style={{ marginBottom: 0 }}>
                <label htmlFor="dev-desc">Developer Bio Summary</label>
                <textarea
                  id="dev-desc"
                  value={draft.developer.description}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      developer: { ...prev.developer, description: e.target.value },
                    }))
                  }
                />
              </div>
            </section>
          )}

          {activeTab === "about" && (
            <section
              id="panel-about"
              role="tabpanel"
              aria-labelledby="tab-about"
              className="admin-panel"
            >
              <div className="admin-panel-header">
                <h2>About Me & Featured Media</h2>
              </div>
              <div className="admin-field">
                <label htmlFor="about-title">About Section Title</label>
                <input
                  id="about-title"
                  value={draft.about.title}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      about: { ...prev.about, title: e.target.value },
                    }))
                  }
                />
              </div>
              <div className="admin-field">
                <label htmlFor="about-desc">About Description</label>
                <textarea
                  id="about-desc"
                  value={draft.about.description}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      about: { ...prev.about, description: e.target.value },
                    }))
                  }
                />
              </div>
              <div className="admin-grid-2">
                <div className="admin-field" style={{ marginBottom: 0 }}>
                  <label htmlFor="about-yt">YouTube Video ID</label>
                  <input
                    id="about-yt"
                    value={draft.about.youtubeVideoId || ""}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        about: { ...prev.about, youtubeVideoId: e.target.value },
                      }))
                    }
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                  />
                </div>
                <div className="admin-field" style={{ marginBottom: 0 }}>
                  <label htmlFor="about-ig">Instagram Reel ID</label>
                  <input
                    id="about-ig"
                    value={draft.about.instagramReelId || ""}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        about: { ...prev.about, instagramReelId: e.target.value },
                      }))
                    }
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                  />
                </div>
              </div>
            </section>
          )}

          {activeTab === "skills" && (
            <section
              id="panel-skills"
              role="tabpanel"
              aria-labelledby="tab-skills"
              className="admin-panel"
            >
              <div className="admin-panel-header">
                <h2>What I Do (Skills & Tools)</h2>
              </div>
              <div className="admin-card-list">
                {(["develop", "design"] as const).map((groupKey) => {
                  const group = draft.skills[groupKey];
                  return (
                    <div key={groupKey} className="admin-item-card">
                      <div className="admin-item-head">
                        <strong>
                          {groupKey === "develop" ? "Card 1 (Develop / Code)" : "Card 2 (Creative / AI)"}
                        </strong>
                      </div>
                      <div className="admin-grid-2">
                        <div className="admin-field">
                          <label htmlFor={`skill-title-${groupKey}`}>Title</label>
                          <input
                            id={`skill-title-${groupKey}`}
                            value={group.title}
                            onChange={(e) =>
                              setDraft((prev) => ({
                                ...prev,
                                skills: {
                                  ...prev.skills,
                                  [groupKey]: { ...prev.skills[groupKey], title: e.target.value },
                                },
                              }))
                            }
                          />
                        </div>
                        <div className="admin-field">
                          <label htmlFor={`skill-desc-${groupKey}`}>Subtitle</label>
                          <input
                            id={`skill-desc-${groupKey}`}
                            value={group.description}
                            onChange={(e) =>
                              setDraft((prev) => ({
                                ...prev,
                                skills: {
                                  ...prev.skills,
                                  [groupKey]: {
                                    ...prev.skills[groupKey],
                                    description: e.target.value,
                                  },
                                },
                              }))
                            }
                          />
                        </div>
                      </div>
                      <div className="admin-field">
                        <label htmlFor={`skill-details-${groupKey}`}>Details</label>
                        <textarea
                          id={`skill-details-${groupKey}`}
                          value={group.details}
                          onChange={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              skills: {
                                ...prev.skills,
                                [groupKey]: { ...prev.skills[groupKey], details: e.target.value },
                              },
                            }))
                          }
                        />
                      </div>
                      <div className="admin-field" style={{ marginBottom: 0 }}>
                        <label htmlFor={`skill-tools-${groupKey}`}>Tools (comma-separated)</label>
                        <input
                          id={`skill-tools-${groupKey}`}
                          value={group.tools.join(", ")}
                          onChange={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              skills: {
                                ...prev.skills,
                                [groupKey]: {
                                  ...prev.skills[groupKey],
                                  tools: e.target.value
                                    .split(",")
                                    .map((t) => t.trim())
                                    .filter(Boolean),
                                },
                              },
                            }))
                          }
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {activeTab === "career" && (
            <section
              id="panel-career"
              role="tabpanel"
              aria-labelledby="tab-career"
              className="admin-panel"
            >
              <div className="admin-panel-header">
                <h2>Career & Education Timeline</h2>
                <button type="button" className="admin-btn primary" onClick={handleAddExperience}>
                  + Add Entry
                </button>
              </div>
              <div className="admin-card-list">
                {draft.experiences.map((exp, index) => (
                  <article key={index} className="admin-item-card">
                    <div className="admin-item-head">
                      <strong>
                        #{index + 1} — {exp.position || "Untitled"}
                      </strong>
                      <button
                        type="button"
                        className="admin-btn small danger"
                        onClick={() =>
                          openConfirmDialog({
                            title: `Remove "${exp.position}"?`,
                            message: "This removes the timeline entry from your draft.",
                            confirmLabel: "Remove Entry",
                            onConfirm: () => {
                              setDraft((prev) => ({
                                ...prev,
                                experiences: prev.experiences.filter((_, i) => i !== index),
                              }));
                            },
                          })
                        }
                      >
                        Delete
                      </button>
                    </div>
                    <div className="admin-grid-2">
                      <div className="admin-field">
                        <label htmlFor={`exp-pos-${index}`}>Position / Degree</label>
                        <input
                          id={`exp-pos-${index}`}
                          value={exp.position}
                          onChange={(e) => handleExperienceChange(index, "position", e.target.value)}
                        />
                      </div>
                      <div className="admin-field">
                        <label htmlFor={`exp-comp-${index}`}>Company / Institute</label>
                        <input
                          id={`exp-comp-${index}`}
                          value={exp.company}
                          onChange={(e) => handleExperienceChange(index, "company", e.target.value)}
                        />
                      </div>
                      <div className="admin-field">
                        <label htmlFor={`exp-period-${index}`}>Period</label>
                        <input
                          id={`exp-period-${index}`}
                          value={exp.period}
                          onChange={(e) => handleExperienceChange(index, "period", e.target.value)}
                        />
                      </div>
                      <div className="admin-field">
                        <label htmlFor={`exp-loc-${index}`}>Location</label>
                        <input
                          id={`exp-loc-${index}`}
                          value={exp.location}
                          onChange={(e) => handleExperienceChange(index, "location", e.target.value)}
                        />
                      </div>
                    </div>
                    <div className="admin-field">
                      <label htmlFor={`exp-desc-${index}`}>Description</label>
                      <textarea
                        id={`exp-desc-${index}`}
                        value={exp.description}
                        onChange={(e) => handleExperienceChange(index, "description", e.target.value)}
                      />
                    </div>
                    <div className="admin-field">
                      <label htmlFor={`exp-resp-${index}`}>Responsibilities (one per line)</label>
                      <textarea
                        id={`exp-resp-${index}`}
                        value={exp.responsibilities.join("\n")}
                        onChange={(e) =>
                          handleExperienceChange(index, "responsibilities", e.target.value)
                        }
                      />
                    </div>
                    <div className="admin-field" style={{ marginBottom: 0 }}>
                      <label htmlFor={`exp-tech-${index}`}>Technologies (comma-separated)</label>
                      <input
                        id={`exp-tech-${index}`}
                        value={exp.technologies.join(", ")}
                        onChange={(e) => handleExperienceChange(index, "technologies", e.target.value)}
                      />
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}

          {activeTab === "contact" && (
            <section
              id="panel-contact"
              role="tabpanel"
              aria-labelledby="tab-contact"
              className="admin-panel"
            >
              <div className="admin-panel-header">
                <h2>Contact, Social Links & Backup</h2>
              </div>
              <div className="admin-grid-2">
                <div className="admin-field">
                  <label htmlFor="contact-email">Primary Email</label>
                  <input
                    id="contact-email"
                    type="email"
                    value={draft.contact.email}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        contact: { ...prev.contact, email: e.target.value },
                        social: { ...prev.social, email: e.target.value },
                      }))
                    }
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                  />
                </div>
                {(["github", "linkedin", "instagram", "youtube", "twitter", "facebook"] as const).map(
                  (platform) => (
                    <div key={platform} className="admin-field">
                      <label htmlFor={`contact-${platform}`}>
                        {platform.charAt(0).toUpperCase() + platform.slice(1)} URL
                      </label>
                      <input
                        id={`contact-${platform}`}
                        type="url"
                        value={draft.contact[platform]}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            contact: { ...prev.contact, [platform]: e.target.value },
                          }))
                        }
                        autoCorrect="off"
                        autoCapitalize="none"
                        spellCheck={false}
                      />
                    </div>
                  )
                )}
              </div>

              <div className="admin-item-card" style={{ marginTop: 12 }}>
                <div className="admin-item-head">
                  <strong>Backup, Restore & Reset</strong>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
                  <button type="button" className="admin-btn" onClick={handleExportJson}>
                    Export Portfolio JSON
                  </button>
                  <label className="admin-file-label">
                    Import Portfolio JSON
                    <input
                      type="file"
                      accept="application/json,.json"
                      className="admin-file-input-hidden"
                      onChange={handleImportJson}
                    />
                  </label>
                  <button
                    type="button"
                    className="admin-btn danger"
                    onClick={() =>
                      openConfirmDialog({
                        title: "Reset portfolio to defaults?",
                        message:
                          "This will restore all projects (including Print & Pickup FastPrint), profile, skills, career, and contact info back to defaultConfig.",
                        confirmLabel: "Reset Everything",
                        onConfirm: async () => {
                          setDraft(clonePortfolio(defaultConfig));
                          const res = await resetPortfolio(sessionToken);
                          setSaveStatus(
                            res.ok
                              ? { type: "success", text: "Portfolio reset to default values." }
                              : { type: "error", text: res.error || "Failed to reset." }
                          );
                        },
                      })
                    }
                  >
                    Reset to Defaults
                  </button>
                </div>
              </div>
            </section>
          )}

          <div className="admin-sticky-savebar">
            <span className="admin-hint">
              {hasUnsavedChanges
                ? "You have unsaved draft changes."
                : "All changes are synced with the active portfolio."}
            </span>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              {hasUnsavedChanges && (
                <button
                  type="button"
                  className="admin-btn"
                  onClick={() => setDraft(clonePortfolio(portfolio))}
                >
                  Discard Draft
                </button>
              )}
              <button
                type="button"
                className="admin-btn primary"
                disabled={isSaving}
                onClick={() => void handleSaveAll()}
              >
                {isSaving ? "Saving…" : "Save All Changes"}
              </button>
            </div>
          </div>
        </main>
      )}

      <dialog
        ref={confirmDialogRef}
        className="admin-confirm-dialog"
        aria-labelledby="confirm-dialog-title"
        onClose={handleDialogClose}
      >
        <h1 id="confirm-dialog-title">{confirmState?.title || "Confirm action"}</h1>
        <p>{confirmState?.message}</p>
        <form method="dialog" className="admin-dialog-actions">
          <button type="submit" value="cancel" className="admin-btn small" autoFocus>
            Cancel
          </button>
          <button type="submit" value="confirm" className="admin-btn small danger">
            {confirmState?.confirmLabel || "Confirm"}
          </button>
        </form>
      </dialog>
    </div>
  );
};

export default Admin;
