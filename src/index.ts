import { Hono } from "hono";
import { upgradeWebSocket, websocket } from "hono/bun";
import { html } from "hono/html";
import { WSContext } from "hono/ws";
// import { serveStatic } from "hono/bun";

// Types
type Log = {
  msg: any;
  ts: string;
};

// App vars
let logs: Log[] = [];
const app = new Hono();

/** Get timestamp (current time) */
function ts(): string {
  return new Date().toISOString();
}

/** Trim logs to a maximum length */
function trimLog(maxLen: number = 10_000) {
  logs = logs.slice(0, maxLen); // Keep the top log entries
}

app.get("/", async (c) => {
  const index = await Bun.file("./public/index.html").text();
  return c.text(index, 200, { "Content-Type": "text/html" });
});

app.get("/favicon.png", async (c) => {
  const favicon = await Bun.file("./public/favicon.png").arrayBuffer();
  return c.body(favicon, 200, { "Content-Type": "image/png" });
});

// app.get("*", serveStatic({ root: "./public" }));

app.get("/api/logs", (c) => {
  return c.json(logs);
});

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

app.post("/api/clear", (c) => {
  logs = [];
  broadcastClear();
  return c.json({ result: true });
});

// WebSocket endpoint for real-time log updates
let wsClients = new Set<WSContext<any>>();
app.get(
  "/ws",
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

export default {
  fetch: app.fetch,
  websocket,
};
