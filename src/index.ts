import { Hono, type Context, type Next } from "hono";
import { upgradeWebSocket, websocket } from "hono/bun";
import { WSContext } from "hono/ws";
import { CookieStore, sessionMiddleware, Session } from "hono-sessions";
import * as client from "openid-client";

// Types
type Log = {
  msg: any;
  ts: string;
};

type SessionData = {
  user?: {
    id: string;
    name?: string;
    email?: string;
  };
  codeVerifier?: string;
  state?: string;
  returnTo?: string;
};

type Env = {
  Variables: {
    session: Session<SessionData>;
    session_key_rotation: boolean;
  };
};

// Configuration from environment variables
const PORT = process.env.PORT || 3000;
const OIDC_ENABLED = ["true", "1", "yes"].includes(
  (process.env.OIDC_ENABLED || "").toLowerCase()
);
const OIDC_ISSUER = process.env.OIDC_ISSUER || "";
const OIDC_CLIENT_ID = process.env.OIDC_CLIENT_ID || "";
const OIDC_CLIENT_SECRET = process.env.OIDC_CLIENT_SECRET || "";
const OIDC_REDIRECT_URI =
  process.env.OIDC_REDIRECT_URI || "http://localhost:3000/auth/callback";
const SESSION_SECRET =
  process.env.SESSION_SECRET || "change-this-secret-in-production-min-32-chars";

// App vars
let logs: Log[] = [];
const app = new Hono<Env>();

// OIDC client configuration (initialized at startup if enabled)
let oidcConfig: client.Configuration | null = null;

/**
 * Initialize OIDC client using discovery
 */
async function initOIDC(): Promise<void> {
  if (!OIDC_ENABLED) {
    console.log("[oidc] Authentication is disabled");
    return;
  }

  if (!OIDC_ISSUER || !OIDC_CLIENT_ID || !OIDC_CLIENT_SECRET) {
    console.error("[oidc] OIDC is enabled but configuration is incomplete");
    console.error(
      "[oidc] Required: OIDC_ISSUER, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET"
    );
    process.exit(1);
  }

  try {
    const issuerUrl = new URL(OIDC_ISSUER);
    oidcConfig = await client.discovery(
      issuerUrl,
      OIDC_CLIENT_ID,
      OIDC_CLIENT_SECRET
    );
    console.log(`[oidc] Client initialized for issuer: ${OIDC_ISSUER}`);
  } catch (error) {
    console.error("[oidc] Failed to initialize OIDC client:", error);
    process.exit(1);
  }
}

// Session middleware - always enabled for consistent behavior
const store = new CookieStore();
app.use(
  "*",
  sessionMiddleware({
    store,
    encryptionKey: SESSION_SECRET,
    expireAfterSeconds: 86400, // 24 hours
    cookieOptions: {
      sameSite: "Lax",
      path: "/",
      httpOnly: true,
    },
  })
);

/**
 * Auth middleware - protects routes when OIDC is enabled
 */
const requireAuth = async (
  c: Context<Env>,
  next: Next
): Promise<Response | void> => {
  if (!OIDC_ENABLED) {
    return next();
  }

  const session = c.get("session") as Session<SessionData>;
  const sessionData = session.get("user");

  if (!sessionData) {
    session.set("returnTo", c.req.url);
    return c.redirect("/auth/login");
  }

  return next();
};

/** Get timestamp (current time) */
function ts(): string {
  return new Date().toISOString();
}

/** Trim logs to a maximum length */
function trimLog(maxLen: number = 10_000) {
  logs = logs.slice(0, maxLen);
}

// ============================================================================
// Auth Routes
// ============================================================================

/**
 * GET /auth/login - Initiate OIDC login flow
 */
app.get("/auth/login", async (c) => {
  if (!OIDC_ENABLED || !oidcConfig) {
    return c.text("OIDC authentication is not configured", 500);
  }

  // Generate PKCE code verifier and challenge
  const codeVerifier = client.randomPKCECodeVerifier();
  const codeChallenge = await client.calculatePKCECodeChallenge(codeVerifier);
  const state = client.randomState();

  // Store in session for callback validation
  const session = c.get("session") as Session<SessionData>;
  session.set("codeVerifier", codeVerifier);
  session.set("state", state);

  // Build authorization URL
  const authorizationUrl = client.buildAuthorizationUrl(oidcConfig, {
    redirect_uri: OIDC_REDIRECT_URI,
    scope: "openid profile email",
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
    state: state,
  });

  return c.redirect(authorizationUrl.href);
});

/**
 * GET /auth/callback - Handle OIDC callback
 */
app.get("/auth/callback", async (c) => {
  if (!OIDC_ENABLED || !oidcConfig) {
    return c.text("OIDC authentication is not configured", 500);
  }

  const session = c.get("session") as Session<SessionData>;
  const codeVerifier = session.get("codeVerifier");
  const expectedState = session.get("state");

  if (!codeVerifier || !expectedState) {
    return c.text("Invalid session state. Please try logging in again.", 400);
  }

  try {
    // Get the current URL for callback validation
    const currentUrl = new URL(c.req.url);

    // Exchange authorization code for tokens
    const tokens = await client.authorizationCodeGrant(oidcConfig, currentUrl, {
      pkceCodeVerifier: codeVerifier,
      expectedState: expectedState,
    });

    // Get claims from ID token
    const claims = tokens.claims();

    if (!claims) {
      throw new Error("No claims in token response");
    }

    // Fetch additional user info from userinfo endpoint
    let userInfo: { name?: string; email?: string } = {};
    try {
      const userInfoResponse = await client.fetchUserInfo(
        oidcConfig,
        tokens.access_token,
        claims.sub
      );
      userInfo = {
        name: userInfoResponse.name as string | undefined,
        email: userInfoResponse.email as string | undefined,
      };
    } catch (userInfoError) {
      // UserInfo fetch failed, use claims from ID token
      console.warn("[oidc] Failed to fetch userinfo, using ID token claims");
      userInfo = {
        name: claims.name as string | undefined,
        email: claims.email as string | undefined,
      };
    }

    // Store user in session
    session.set("user", {
      id: claims.sub,
      name: userInfo.name,
      email: userInfo.email,
    });

    // Clean up PKCE data
    session.set("codeVerifier", undefined);
    session.set("state", undefined);

    // Redirect to original destination or home
    const returnTo = session.get("returnTo") || "/";
    session.set("returnTo", undefined);

    return c.redirect(returnTo);
  } catch (error) {
    console.error("[oidc] Callback error:", error);
    return c.text("Authentication failed. Please try again.", 500);
  }
});

/**
 * GET /auth/logout - Clear session and logout
 */
app.get("/auth/logout", async (c) => {
  const session = c.get("session") as Session<SessionData>;
  session.set("user", undefined);
  session.set("codeVerifier", undefined);
  session.set("state", undefined);
  session.set("returnTo", undefined);
  return c.redirect("/");
});

/**
 * GET /auth/user - Get current authenticated user info
 */
app.get("/auth/user", async (c) => {
  if (!OIDC_ENABLED) {
    return c.json({ authenticated: false, oidcEnabled: false });
  }

  const session = c.get("session") as Session<SessionData>;
  const user = session.get("user");

  if (user) {
    return c.json({ authenticated: true, user });
  }

  return c.json({ authenticated: false });
});

// ============================================================================
// Protected Routes (require auth when OIDC enabled)
// ============================================================================

/**
 * GET / - Home page (protected)
 */
app.get("/", requireAuth, async (c) => {
  const index = await Bun.file("./public/index.html").text();
  return c.text(index, 200, { "Content-Type": "text/html" });
});

/**
 * GET /api/logs - Get all logs (protected)
 */
app.get("/api/logs", requireAuth, (c) => {
  return c.json(logs);
});

/**
 * POST /api/clear - Clear all logs (protected)
 */
app.post("/api/clear", requireAuth, (c) => {
  logs = [];
  broadcastClear();
  return c.json({ result: true });
});

/**
 * GET /ws - WebSocket endpoint for real-time updates (protected)
 */
let wsClients = new Set<WSContext<any>>();
app.get(
  "/ws",
  requireAuth,
  upgradeWebSocket((c) => {
    return {
      onOpen(_, ws) {
        wsClients.add(ws);
        console.log("[ws] connected");
      },
      onClose: (_, ws) => {
        wsClients.delete(ws);
        console.log("[ws] disconnected");
      },
    };
  })
);

// ============================================================================
// Open Routes (no auth required)
// ============================================================================

/**
 * GET /favicon.png - Static asset
 */
app.get("/favicon.png", async (c) => {
  const favicon = await Bun.file("./public/favicon.png").arrayBuffer();
  return c.body(favicon, 200, { "Content-Type": "image/png" });
});

/**
 * POST /api/log - Accept logs from external services (always open)
 * This endpoint remains open to allow external services to send logs
 * without requiring authentication.
 */
app.post("/api/log", async (c) => {
  const data = await c.req.json();
  const log: Log = {
    msg: data,
    ts: ts(),
  };
  logs.unshift(log);
  broadcastLog(log);
  console.log(log);

  // Trim the log so that it doesn't grow indefinitely
  trimLog();

  return c.json({ result: true });
});

// ============================================================================
// WebSocket Broadcast Functions
// ============================================================================

/** Broadcast new log to all connected WebSocket clients */
function broadcastLog(log: Log) {
  const logStr = JSON.stringify(log);
  wsClients.forEach((ws) => {
    ws.send(logStr);
  });
}

/** Broadcast clear event to all connected WebSocket clients */
function broadcastClear() {
  wsClients.forEach((ws) => {
    ws.send(JSON.stringify({ type: "clear" }));
  });
}

// ============================================================================
// Server Initialization
// ============================================================================

// Initialize OIDC client before starting server
await initOIDC();

console.log(`[server] Starting on port ${PORT}`);
console.log(`[server] OIDC authentication: ${OIDC_ENABLED ? "enabled" : "disabled"}`);

export default {
  fetch: app.fetch,
  websocket,
  port: PORT,
};
