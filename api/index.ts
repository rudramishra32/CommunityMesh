import type { IncomingMessage, ServerResponse } from "node:http";
import { createApp } from "../src/app.js";

const app = createApp();

export default function handler(
  req: IncomingMessage & { url?: string },
  res: ServerResponse
) {
  if (req.url && req.url.includes("__path=")) {
    const parsed = new URL(req.url, "http://localhost");
    const sub = parsed.searchParams.get("__path") || "";
    parsed.searchParams.delete("__path");
    const qs = parsed.searchParams.toString();
    const normalizedSub = sub.startsWith("/") ? sub : `/${sub}`;
    req.url = `/api${normalizedSub}${qs ? `?${qs}` : ""}`;
  }
  return app(req as never, res as never);
}
