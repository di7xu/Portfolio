import { defineConfig, loadEnv, Plugin } from "vite";
import react from "@vitejs/plugin-react";
import authConfigHandler from "./api/auth/config.js";
import authPasswordHandler from "./api/auth/password.js";
import authVerifyTotpHandler from "./api/auth/verify-totp.js";
import authTotpSetupHandler from "./api/auth/totp-setup.js";
import authSessionHandler from "./api/auth/session.js";
import authLogoutHandler from "./api/auth/logout.js";
import portfolioHandler from "./api/portfolio.js";

function localApiPlugin(env: Record<string, string>): Plugin {
  const groqKey = env.GROQ_API_KEY || process.env.GROQ_API_KEY || "";
  const groqModel = env.GROQ_MODEL || process.env.GROQ_MODEL || "qwen/qwen3.8-27b";

  // Sync loaded .env variables into process.env for local API handlers
  const passthroughKeys = [
    "ADMIN_TOTP_SECRET",
    "ADMIN_SESSION_SECRET",
    "ADMIN_PASSWORD_HASH",
    "ADMIN_PASSWORD",
    "SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
    "SUPABASE_ANON_KEY",
    "SUPABASE_PORTFOLIO_TABLE",
    "GITHUB_TOKEN",
    "GITHUB_PORTFOLIO_TOKEN",
    "GITHUB_REPO",
    "GITHUB_PORTFOLIO_REPO",
    "GITHUB_BRANCH",
    "GITHUB_PORTFOLIO_PATH",
  ];
  for (const key of passthroughKeys) {
    if (env[key] && !process.env[key]) {
      process.env[key] = env[key];
    }
  }

  return {
    name: "local-portfolio-api",
    configureServer(server) {
      server.middlewares.use("/api/auth/config", (req, res) => void authConfigHandler(req, res));
      server.middlewares.use("/api/auth/password", (req, res) => void authPasswordHandler(req, res));
      server.middlewares.use("/api/auth/verify-totp", (req, res) => void authVerifyTotpHandler(req, res));
      server.middlewares.use("/api/auth/totp-setup", (req, res) => void authTotpSetupHandler(req, res));
      server.middlewares.use("/api/auth/session", (req, res) => void authSessionHandler(req, res));
      server.middlewares.use("/api/auth/logout", (req, res) => void authLogoutHandler(req, res));
      server.middlewares.use("/api/portfolio", (req, res) => void portfolioHandler(req, res));

      server.middlewares.use("/api/chat", async (req: any, res: any) => {
        if (req.method !== "POST") {
          res.statusCode = 405;
          res.end(JSON.stringify({ error: "Method not allowed" }));
          return;
        }

        let body = "";
        req.on("data", (chunk: any) => {
          body += chunk;
        });

        req.on("end", async () => {
          try {
            const { messages } = JSON.parse(body || "{}");
            const apiKey = groqKey || process.env.GROQ_API_KEY;

            if (!apiKey) {
              res.statusCode = 500;
              res.end(JSON.stringify({ error: "Missing GROQ_API_KEY" }));
              return;
            }

            const model = groqModel || process.env.GROQ_MODEL || "qwen/qwen3.8-27b";
            const groqRes = await fetch("https://api.groq.com/openai/v1/chat/completions", {
              method: "POST",
              headers: {
                Authorization: `Bearer ${apiKey}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                model,
                messages,
                temperature: 0.7,
                max_tokens: 350,
              }),
            });

            const data = await groqRes.json();
            if (data?.choices && data.choices[0]?.message) {
              const msg = data.choices[0].message;
              if (!msg.content && msg.reasoning) {
                msg.content = msg.reasoning;
              }
            }
            res.setHeader("Content-Type", "application/json");
            res.statusCode = groqRes.status;
            res.end(JSON.stringify(data));
          } catch (err: unknown) {
            res.statusCode = 500;
            const message = err instanceof Error ? err.message : "Unknown error";
            res.end(JSON.stringify({ error: message }));
          }
        });
      });
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");

  return {
    plugins: [react(), localApiPlugin(env)],
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            three: ["three", "three-stdlib"],
            gsap: ["gsap"],
            vendor: ["react", "react-dom", "react-router-dom"],
          },
        },
      },
      chunkSizeWarningLimit: 1000,
      minify: "terser",
      terserOptions: {
        compress: {
          drop_console: true,
          drop_debugger: true,
        },
      },
    },
    optimizeDeps: {
      include: ["three", "gsap", "lenis"],
    },
  };
});
