import http from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import { createApp } from "./src/app.js";
import { resolveUserFromToken } from "./src/auth.js";
import { getStore, nextSeq } from "./src/store.js";
import { ApiError, MeshHub, MeshMessage, fullNameOf } from "./src/types.js";

const sockets = new Set<WebSocket>();

const hub: MeshHub = {
  connectedCount() {
    for (const ws of sockets) {
      if (ws.readyState !== WebSocket.OPEN) {
        sockets.delete(ws);
      }
    }
    return sockets.size;
  },
  broadcast(message: MeshMessage) {
    const payload = JSON.stringify({ type: "mesh-message", payload: message });
    for (const ws of sockets) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(payload);
      } else {
        sockets.delete(ws);
      }
    }
  },
};

const app = createApp(hub);

if (!process.env.VERCEL) {
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: "/ws/mesh" });

  wss.on("connection", (ws, req) => {
    sockets.add(ws);
    let queryToken: string | null = null;
    try {
      const url = new URL(req.url || "/ws/mesh", "http://localhost");
      queryToken = url.searchParams.get("token");
    } catch {
      queryToken = null;
    }

    ws.on("message", (raw) => {
      try {
        const data = JSON.parse(raw.toString());
        if (String(data?.type || "").toLowerCase() !== "send") {
          ws.send(JSON.stringify({ type: "error", message: "Unsupported message type." }));
          return;
        }
        const token =
          typeof data?.token === "string" && data.token.trim()
            ? data.token.trim()
            : queryToken;
        const sender = resolveUserFromToken(token);
        const content = typeof data?.content === "string" ? data.content.trim() : "";
        if (!content || content.length > 1000) {
          ws.send(
            JSON.stringify({
              type: "error",
              message: "Message must contain 1 to 1000 characters.",
            })
          );
          return;
        }
        const store = getStore();
        const saved: MeshMessage = {
          id: nextSeq(store, "message"),
          senderId: sender.id,
          senderName: fullNameOf(sender),
          content,
          deliveryStatus: hub.connectedCount() > 0 ? "DELIVERED" : "STORED",
          hopCount: 1,
          createdAt: new Date().toISOString(),
        };
        store.meshMessages.push(saved);
        hub.broadcast(saved);
        ws.send(JSON.stringify({ type: "sent", payload: saved }));
      } catch (err) {
        const message =
          err instanceof ApiError
            ? err.message
            : "Could not process the message. Please try again.";
        ws.send(JSON.stringify({ type: "error", message }));
      }
    });

    ws.on("close", () => {
      sockets.delete(ws);
    });

    ws.on("error", () => {
      sockets.delete(ws);
    });
  });

  const port = Number(process.env.PORT || 3000);
  server.listen(port, "0.0.0.0", () => {
    console.log(`Community Mesh server listening on http://0.0.0.0:${port}`);
  });
}

export default app;
