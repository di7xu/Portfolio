import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import QRCode from "qrcode";
import { ExperienceItem, PortfolioData, ProjectItem, TechStackItem, defaultConfig } from "../config";
import { StorageMode, usePortfolio } from "../context/PortfolioContext";
import "./Admin.css";

interface TotpSetupInfo {
  issuer: string;
  account: string;
  secretBase32: string;
  otpauthUri: string;
}

type AdminTab = "projects" | "profile" | "about" | "skills" | "techstack" | "career" | "contact";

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
  if (mode === "github") return "GitHub Auto-Sync (di7xu/Portfolio)";
  if (mode === "local-file") return "Server Storage (data/portfolio.json)";
  if (mode === "serverless-readonly") return "Browser Cache (Read-only Serverless)";
  return "Browser Cache";
}

const Admin = () => {
  const { portfolio, savePortfolio, resetPortfolio } = usePortfolio();

  const [authenticated, setAuthenticated] = useState(false);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [step1Token, setStep1Token] = useState<string | null>(null);

  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [totpCode, setTotpCode] = useState("");
  const [authError, setAuthError] = useState("");
  const [authBusy, setAuthBusy] = useState(false);

  const [totpSetup, setTotpSetup] = useState<TotpSetupInfo | null>(null);
  const [totpQrDataUrl, setTotpQrDataUrl] = useState<string>("");
  const [copiedSecret, setCopiedSecret] = useState(false);

  const [draft, setDraft] = useState<PortfolioData>(() => clonePortfolio(portfolio));
  const [activeTab, setActiveTab] = useState<AdminTab>("projects");
  const [saveStatus, setSaveStatus] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const [githubRepoName, setGithubRepoName] = useState("");
  const [githubFetching, setGithubFetching] = useState(false);
  const [newTech, setNewTech] = useState<TechStackItem>({ name: "", icon: "", url: "" });
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);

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

  // Clear any legacy cookie on mount so every visit to /admin strictly requires fresh 2-step auth
  useEffect(() => {
    void fetch("/api/auth/logout", { method: "POST", credentials: "include" }).catch(() => {});
  }, []);

  // Load Authenticator QR/secret once authenticated so backup devices can be paired anytime
  useEffect(() => {
    if (!authenticated) {
      setTotpSetup(null);
      setTotpQrDataUrl("");
      return;
    }
    let cancelled = false;
    async function loadTotpSetup() {
      try {
        const headers: Record<string, string> = {};
        if (sessionToken) {
          headers.Authorization = `Bearer ${sessionToken}`;
        }
        const res = await fetch("/api/auth/totp-setup", {
          credentials: "include",
          headers,
        });
        if (!res.ok) return;
        const data = (await res.json()) as TotpSetupInfo;
        if (cancelled) return;
        setTotpSetup(data);
        const qrUrl = await QRCode.toDataURL(data.otpauthUri, {
          width: 220,
          margin: 1,
          color: { dark: "#0b080c", light: "#ffffff" },
        });
        if (!cancelled) setTotpQrDataUrl(qrUrl);
      } catch {
        // Non-blocking
      }
    }
    void loadTotpSetup();
    return () => {
      cancelled = true;
    };
  }, [authenticated, sessionToken]);

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password) return;

    setAuthBusy(true);
    setAuthError("");
    try {
      const response = await fetch("/api/auth/password", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data?.step1Verified) {
        setAuthError(data?.error || "Password verification failed.");
        return;
      }
      setStep1Token(data.step1Token);
      setPassword("");
      setTotpCode("");
    } catch {
      setAuthError("Network error verifying password.");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleTotpSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanedCode = totpCode.replace(/\s+/g, "");
    if (!step1Token || !/^\d{6}$/.test(cleanedCode)) {
      setAuthError("Please enter a valid 6-digit Authenticator code.");
      return;
    }

    setAuthBusy(true);
    setAuthError("");
    try {
      const response = await fetch("/api/auth/verify-totp", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ step1Token, code: cleanedCode }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data?.authenticated) {
        setAuthError(data?.error || "Authenticator code verification failed.");
        return;
      }
      setAuthenticated(true);
      setSessionToken(data.token || null);
      setTotpCode("");
      setStep1Token(null);
      setDraft(clonePortfolio(portfolio));
    } catch {
      setAuthError("Network error verifying Authenticator code.");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST", credentials: "include" }).catch(() => {});
    setAuthenticated(false);
    setSessionToken(null);
    setStep1Token(null);
    setPassword("");
    setTotpCode("");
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
      if (result.error?.toLowerCase().includes("unauthorized")) {
        setAuthenticated(false);
        setSessionToken(null);
        setStep1Token(null);
        setAuthError("Session expired. Please verify Password and Authenticator code again.");
        return;
      }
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
      if (typeof reader.result !== "string") return;
      const rawDataUrl = reader.result;
      const img = new Image();
      img.onload = () => {
        const maxDim = 1200;
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          handleProjectChange(index, "image", rawDataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const compressed = canvas.toDataURL("image/webp", 0.82);
        handleProjectChange(index, "image", compressed.startsWith("data:image/webp") ? compressed : rawDataUrl);
      };
      img.onerror = () => handleProjectChange(index, "image", rawDataUrl);
      img.src = rawDataUrl;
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
        technologies:
          [repo.language, ...(Array.isArray(repo.topics) ? repo.topics.slice(0, 4) : [])]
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

  const techList = draft.techStack ?? defaultConfig.techStack ?? [];

  const handleAddTech = (e: FormEvent) => {
    e.preventDefault();
    const name = newTech.name.trim();
    if (!name) return;
    const icon =
      newTech.icon.trim() ||
      `https://cdn.jsdelivr.net/gh/devicons/devicon/icons/${name.toLowerCase().replace(/[^a-z0-9]/g, "")}/${name.toLowerCase().replace(/[^a-z0-9]/g, "")}-original.svg`;
    const url = newTech.url.trim() || `https://www.google.com/search?q=${encodeURIComponent(name)}`;
    setDraft((prev) => ({
      ...prev,
      techStack: [{ name, icon, url }, ...(prev.techStack ?? defaultConfig.techStack ?? [])],
    }));
    setNewTech({ name: "", icon: "", url: "" });
  };

  const handleTechChange = (index: number, field: keyof TechStackItem, value: string) => {
    setDraft((prev) => {
      const next = [...(prev.techStack ?? defaultConfig.techStack ?? [])];
      next[index] = { ...next[index], [field]: value };
      return { ...prev, techStack: next };
    });
  };

  const handleTechMove = (index: number, direction: -1 | 1) => {
    const current = draft.techStack ?? defaultConfig.techStack ?? [];
    const target = index + direction;
    if (target < 0 || target >= current.length) return;
    const next = [...current];
    [next[index], next[target]] = [next[target], next[index]];
    setDraft((prev) => ({ ...prev, techStack: next }));
  };

  const handleTechRemove = (index: number) => {
    setDraft((prev) => ({
      ...prev,
      techStack: (prev.techStack ?? defaultConfig.techStack ?? []).filter((_, i) => i !== index),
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

  const handleCopyTotpSecret = async () => {
    if (!totpSetup?.secretBase32) return;
    try {
      await navigator.clipboard.writeText(totpSetup.secretBase32);
      setCopiedSecret(true);
      setTimeout(() => setCopiedSecret(false), 2500);
    } catch {
      // Ignore clipboard failure
    }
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
              Built-in 2-Step Verified Dynamic Content & Project Studio
            </p>
          </div>
        </div>

        {authenticated && (
          <div className="admin-topbar-actions">
            <button
              type="button"
              className="admin-btn primary small"
              disabled={isSaving}
              onClick={() => void handleSaveAll()}
            >
              {isSaving ? "Saving…" : hasUnsavedChanges ? "Save Changes *" : "Save Changes"}
            </button>
            <button type="button" className="admin-btn small" onClick={handleLogout}>
              Sign Out
            </button>
          </div>
        )}
      </header>

      {!authenticated ? (
        <main className="admin-auth-shell">
          <nav aria-label="Verification progress">
            <ol className="admin-progress-list">
              <li
                className={`admin-progress-step ${step1Token ? "done" : "active"}`}
                aria-current={!step1Token ? "step" : undefined}
              >
                <span className="admin-step-num">{step1Token ? "✓" : "1"}</span>
                <span>Password</span>
              </li>
              <li
                className={`admin-progress-step ${step1Token ? "active" : ""}`}
                aria-current={step1Token ? "step" : undefined}
              >
                <span className="admin-step-num">2</span>
                <span>Authenticator Code</span>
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
              <h2 id="step1-heading" className="admin-auth-heading" style={{ marginBottom: 18 }}>
                Admin Login
              </h2>

              <form onSubmit={handlePasswordSubmit}>
                <div className="admin-field">
                  <label htmlFor="admin-password">Password</label>
                  <div className="password-input-wrap">
                    <input
                      id="admin-password"
                      name="password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="current-password"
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
                  {authBusy ? "Checking…" : "Continue →"}
                </button>
              </form>
            </section>
          ) : (
            <section aria-labelledby="step2-heading">
              <div className="admin-item-head" style={{ marginBottom: 18, paddingBottom: 12 }}>
                <h2 id="step2-heading" className="admin-auth-heading" style={{ margin: 0 }}>
                  Authenticator Code
                </h2>
                <button
                  type="button"
                  className="admin-btn small"
                  onClick={() => {
                    setStep1Token(null);
                    setTotpCode("");
                    setAuthError("");
                  }}
                >
                  ← Back
                </button>
              </div>

              <form onSubmit={handleTotpSubmit}>
                <div className="admin-field">
                  <label htmlFor="admin-totp">6-Digit Code</label>
                  <input
                    id="admin-totp"
                    name="code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    placeholder="000000"
                    className="totp-code-input"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    required
                    autoFocus
                  />
                </div>

                <button
                  type="submit"
                  className="admin-btn primary"
                  style={{ width: "100%" }}
                  disabled={authBusy}
                >
                  {authBusy ? "Verifying…" : "Verify & Login"}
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
                ["techstack", `Tech Stack (${techList.length})`],
                ["career", `Career (${draft.experiences.length})`],
                ["contact", "Contact, 2FA & Backup"],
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

          {activeTab === "techstack" && (
            <section
              id="panel-techstack"
              role="tabpanel"
              aria-labelledby="tab-techstack"
              className="admin-panel"
            >
              <div className="admin-panel-header">
                <div>
                  <h2>Tech Stack</h2>
                  <p className="admin-subtitle">
                    Add, edit, reorder, or remove technologies shown in the Tech Stack section.
                  </p>
                </div>
              </div>

              <form className="admin-github-import" onSubmit={handleAddTech}>
                <div className="admin-field">
                  <label htmlFor="new-tech-name">Name</label>
                  <input
                    id="new-tech-name"
                    type="text"
                    placeholder="e.g. Docker"
                    value={newTech.name}
                    onChange={(e) => setNewTech((prev) => ({ ...prev, name: e.target.value }))}
                    required
                  />
                </div>
                <div className="admin-field">
                  <label htmlFor="new-tech-icon">Icon URL (optional)</label>
                  <input
                    id="new-tech-icon"
                    type="text"
                    placeholder="https://cdn.jsdelivr.net/gh/devicons/devicon/..."
                    value={newTech.icon}
                    onChange={(e) => setNewTech((prev) => ({ ...prev, icon: e.target.value }))}
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                  />
                </div>
                <div className="admin-field">
                  <label htmlFor="new-tech-url">Website URL (optional)</label>
                  <input
                    id="new-tech-url"
                    type="url"
                    placeholder="https://docker.com"
                    value={newTech.url}
                    onChange={(e) => setNewTech((prev) => ({ ...prev, url: e.target.value }))}
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                  />
                </div>
                <button type="submit" className="admin-btn primary">
                  + Add Tech
                </button>
              </form>

              <div className="techstack-admin-grid">
                {techList.map((tech, index) => (
                  <article key={`${tech.name}-${index}`} className="techstack-admin-card">
                    <div className="techstack-admin-head">
                      <div className="techstack-admin-preview">
                        <img
                          src={tech.icon || "/images/placeholder.webp"}
                          alt={tech.name}
                        />
                        <strong>#{index + 1} {tech.name}</strong>
                      </div>
                      <div style={{ display: "flex", gap: 6 }}>
                        <button
                          type="button"
                          className="admin-btn small"
                          disabled={index === 0}
                          aria-label={`Move ${tech.name} up`}
                          onClick={() => handleTechMove(index, -1)}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="admin-btn small"
                          disabled={index === techList.length - 1}
                          aria-label={`Move ${tech.name} down`}
                          onClick={() => handleTechMove(index, 1)}
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          className="admin-btn small danger"
                          aria-label={`Remove ${tech.name}`}
                          onClick={() => handleTechRemove(index)}
                        >
                          ✕
                        </button>
                      </div>
                    </div>

                    <div className="admin-field">
                      <label htmlFor={`tech-name-${index}`}>Name</label>
                      <input
                        id={`tech-name-${index}`}
                        value={tech.name}
                        onChange={(e) => handleTechChange(index, "name", e.target.value)}
                      />
                    </div>
                    <div className="admin-field">
                      <label htmlFor={`tech-icon-${index}`}>Icon URL</label>
                      <input
                        id={`tech-icon-${index}`}
                        value={tech.icon}
                        onChange={(e) => handleTechChange(index, "icon", e.target.value)}
                        autoCorrect="off"
                        autoCapitalize="none"
                        spellCheck={false}
                      />
                    </div>
                    <div className="admin-field">
                      <label htmlFor={`tech-url-${index}`}>Website URL</label>
                      <input
                        id={`tech-url-${index}`}
                        value={tech.url}
                        onChange={(e) => handleTechChange(index, "url", e.target.value)}
                        autoCorrect="off"
                        autoCapitalize="none"
                        spellCheck={false}
                      />
                    </div>
                  </article>
                ))}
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
                <h2>Contact, 2FA Security & Backup</h2>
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

              {totpSetup && (
                <div className="admin-item-card" style={{ marginTop: 12 }}>
                  <div className="admin-item-head">
                    <strong>Authenticator App Backup QR (2-Step Verification)</strong>
                  </div>
                  <div className="totp-setup-card">
                    {totpQrDataUrl && (
                      <div className="totp-qr-frame">
                        <img src={totpQrDataUrl} alt="Authenticator App QR code for DilipPortfolio" />
                      </div>
                    )}
                    <div style={{ flex: "1 1 260px" }}>
                      <p className="admin-auth-desc" style={{ marginBottom: 12 }}>
                        Scan this QR code in <strong>Google Authenticator</strong> or{" "}
                        <strong>Microsoft Authenticator</strong> to add your portfolio 2FA on another phone.
                      </p>
                      <div className="totp-secret-box">
                        <span>{totpSetup.secretBase32}</span>
                        <button type="button" className="admin-btn small" onClick={() => void handleCopyTotpSecret()}>
                          {copiedSecret ? "Copied ✓" : "Copy Key"}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              <div className="admin-item-card" style={{ marginTop: 16 }}>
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
            <span
              className="admin-hint"
              style={
                saveStatus
                  ? { color: saveStatus.type === "error" ? "#fecaca" : "#bbf7d0" }
                  : undefined
              }
            >
              {saveStatus
                ? saveStatus.text
                : hasUnsavedChanges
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
