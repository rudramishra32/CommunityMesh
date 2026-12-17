import path from "node:path";
import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { authMiddleware } from "./auth.js";
import { createApiRouter } from "./routes.js";
import { getStore } from "./store.js";
import { MeshHub } from "./types.js";

const noopHub: MeshHub = {
  connectedCount: () => 0,
  broadcast: () => {},
};

export function createApp(hub: MeshHub = noopHub): Express {
  // Ensure store is initialized and seeded on app boot.
  getStore();

  const app = express();
  app.use((req, _res, next) => {
    // Guard against serverless runtimes that pre-parse req.body before Express runs.
    if (req.body && typeof req.body === "object" && !("_body" in req)) {
      (req as unknown as { _body: boolean })._body = true;
    }
    next();
  });
  app.use(express.json({ limit: "1mb" }));
  app.use(authMiddleware);
  app.use("/api", createApiRouter(hub));

  app.use("/api", (_req, res) => {
    res.status(404).json({ message: "Endpoint not found." });
  });

  const publicDir = path.join(process.cwd(), "public");
  app.use(express.static(publicDir));

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const message = err instanceof Error ? err.message : "Bad request.";
    res.status(400).json({ message });
  });

  return app;
}
