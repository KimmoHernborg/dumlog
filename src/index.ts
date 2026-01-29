import { Hono } from "hono";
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

// App vars
let logs: Log[] = [];
const app = new Hono<Env>();

// OIDC Configuration from environment variables
const OIDC_ENABLED = ["true", "1", "yes"].includes(
  (process.env.OIDC_ENABLED || "").toLowerCase(),
);
const OIDC_ISSUER = process.env.OIDC_ISSUER || "";
const OIDC_CLIENT_ID = process.env.OIDC_CLIENT_ID || "";
const OIDC_CLIENT_SECRET = process.env.OIDC_CLIENT_SECRET || "";
const OIDC_REDIRECT_URI =
  process.env.OIDC_REDIRECT_URI || "http://localhost:3000/auth/callback";
const SESSION_SECRET =
  process.env.SESSION_SECRET || "change-this-secret-in-production";
const PORT = process.env.PORT || 3000;

let config: client.Configuration | null = null;

// Initialize OIDC client
async function initOIDC() {
  if (!OIDC_ENABLED) {
    console.log("OIDC authentication is disabled");
    return;
  }

  if (!OIDC_ISSUER || !OIDC_CLIENT_ID || !OIDC_CLIENT_SECRET) {
    console.error("OIDC is enabled but configuration is incomplete");
    console.error("Required: OIDC_ISSUER, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET");
    process.exit(1);
  }

  try {
    const issuerUrl = new URL(OIDC_ISSUER);
    config = await client.discovery(
      issuerUrl,
      OIDC_CLIENT_ID,
      OIDC_CLIENT_SECRET,
    );
    console.log(`OIDC client initialized for ${OIDC_ISSUER}`);
  } catch (error) {
    console.error("Failed to initialize OIDC client:", error);
    process.exit(1);
  }
}

// Session middleware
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
  }),
);

// Auth middleware - protect routes when OIDC is enabled
const requireAuth = async (c: any, next: any) => {
  if (!OIDC_ENABLED) {
    return next();
  }

  const session = c.get("session") as SessionData;
  if (!session.user) {
    session.returnTo = c.req.url;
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
  logs = logs.slice(0, maxLen); // Keep the top log entries
}

// Auth routes
app.get("/auth/login", async (c) => {
  if (!OIDC_ENABLED || !config) {
    return c.text("OIDC not configured", 500);
  }

  const codeVerifier = client.randomPKCECodeVerifier();
  const codeChallenge = await client.calculatePKCECodeChallenge(codeVerifier);
  const state = client.randomState();

  const session = c.get("session") as SessionData;
  session.codeVerifier = codeVerifier;
  session.state = state;

  const redirectTo = new URL(config.serverMetadata().authorization_endpoint!);
  redirectTo.searchParams.set("client_id", config.clientMetadata().client_id);
  redirectTo.searchParams.set("redirect_uri", OIDC_REDIRECT_URI);
  redirectTo.searchParams.set("response_type", "code");
  redirectTo.searchParams.set("scope", "openid profile email");
  redirectTo.searchParams.set("code_challenge", codeChallenge);
  redirectTo.searchParams.set("code_challenge_method", "S256");
  redirectTo.searchParams.set("state", state);

  return c.redirect(redirectTo.toString());
});

app.get("/auth/callback", async (c) => {
  if (!OIDC_ENABLED || !config) {
    return c.text("OIDC not configured", 500);
  }

  const session = c.get("session") as SessionData;
  const currentUrl = new URL(c.req.url);
  const params = client.validateAuthResponse(
    config.serverMetadata(),
    config.clientMetadata(),
    currentUrl,
    session.state,
  );

  if (client.isOAuth2Error(params)) {
    console.error("OAuth2 error:", params);
    return c.text("Authentication failed", 500);
  }

  try {
    const tokens = await client.authorizationCodeGrant(config, params, {
      pkceCodeVerifier: session.codeVerifier,
      expectedState: session.state,
    });

    const claims = client.getValidatedIdTokenClaims(tokens);

    // Fetch userinfo for additional claims
    const userinfoResponse = await client.fetchUserInfo(
      config,
      tokens.access_token,
      claims.sub,
    );
    const userinfo = await client.processUserInfoResponse(
      config,
      claims.sub,
      userinfoResponse,
    );

    session.user = {
      id: claims.sub,
      name: userinfo.name as string,
      email: userinfo.email as string,
    };

    delete session.codeVerifier;
    delete session.state;
    const returnTo = session.returnTo || "/";
    delete session.returnTo;

    return c.redirect(returnTo);
  } catch (error) {
    console.error("OIDC callback error:", error);
    return c.text("Authentication failed", 500);
  }
});

app.get("/auth/logout", async (c) => {
  const session = c.get("session") as SessionData;
  session.user = undefined;
  return c.redirect("/");
});

app.get("/auth/user", async (c) => {
  if (!OIDC_ENABLED) {
    return c.json({ authenticated: false });
  }

  const session = c.get("session") as SessionData;
  if (session.user) {
    return c.json({ authenticated: true, user: session.user });
  }
  return c.json({ authenticated: false });
});

app.get("/", requireAuth, async (c) => {
  const index = await Bun.file("./public/index.html").text();
  return c.text(index, 200, { "Content-Type": "text/html" });
});

app.get("/favicon.png", async (c) => {
  const favicon = await Bun.file("./public/favicon.png").arrayBuffer();
  return c.body(favicon, 200, { "Content-Type": "image/png" });
});

// app.get("*", serveStatic({ root: "./public" }));

app.get("/api/logs", requireAuth, (c) => {
  return c.json(logs);
});

app.post("/api/log", requireAuth, async (c) => {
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

app.post("/api/clear", requireAuth, (c) => {
  logs = [];
  broadcastClear();
  return c.json({ result: true });
});

// WebSocket endpoint for real-time log updates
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
  }),
);

// Broadcast new logs to all connected WebSocket clients
function broadcastLog(log: Log) {
  const logStr = JSON.stringify(log);
  wsClients.forEach((ws) => {
    ws.send(logStr);
  });
}

// Broadcast clear to all connected WebSocket clients
function broadcastClear() {
  wsClients.forEach((ws) => {
    ws.send(JSON.stringify({ type: "clear" }));
  });
}

// Initialize OIDC and start server
await initOIDC();

console.log(`Server starting on port ${PORT}`);
console.log(`OIDC authentication: ${OIDC_ENABLED ? "enabled" : "disabled"}`);

export default {
  fetch: app.fetch,
  websocket,
  port: PORT,
};
