import crypto from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { ApiError, UserAccount, UserRole } from "./types.js";
import { getStore, nextSeq } from "./store.js";

export type AccessRule = "PUBLIC" | "AUTHENTICATED" | "RESPONDER" | "ADMIN";

export const TOKEN_HEADER = "x-auth-token";
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_LOGIN_FAILURES = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

const TOKEN_SECRET =
  process.env.AUTH_SECRET ||
  process.env.MESH_AUTH_SECRET ||
  "community-mesh-stateless-session-secret-v1";

interface AttemptRecord {
  failures: number;
  windowStart: number;
}

interface TokenClaims {
  uid: number;
  email: string;
  firstName: string;
  lastName: string;
  phone: string;
  userType: string;
  role: UserRole;
  rescueTeamId: number | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  latitude: number | null;
  longitude: number | null;
  exp: number;
}

const g = globalThis as unknown as {
  __loginAttempts?: Map<string, AttemptRecord>;
  __revokedTokens?: Set<string>;
};
const loginAttempts = (g.__loginAttempts ??= new Map());
const revokedTokens = (g.__revokedTokens ??= new Set());

export function checkLoginAllowed(email: string): void {
  const rec = loginAttempts.get(email);
  if (!rec) return;
  if (Date.now() > rec.windowStart + LOGIN_WINDOW_MS) {
    loginAttempts.delete(email);
    return;
  }
  if (rec.failures >= MAX_LOGIN_FAILURES) {
    throw new ApiError(429, "Too many failed login attempts. Please wait 15 minutes and try again.");
  }
}

export function recordLoginFailure(email: string): void {
  const now = Date.now();
  const rec = loginAttempts.get(email);
  if (!rec || now > rec.windowStart + LOGIN_WINDOW_MS) {
    loginAttempts.set(email, { failures: 1, windowStart: now });
  } else {
    rec.failures += 1;
  }
}

export function recordLoginSuccess(email: string): void {
  loginAttempts.delete(email);
}

function signData(data: string): string {
  return crypto.createHmac("sha256", TOKEN_SECRET).update(data).digest("base64url");
}

export function signPayload(payload: unknown): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${encoded}.${signData(encoded)}`;
}

export function verifySignedPayload<T>(token: string): T | null {
  if (typeof token !== "string") return null;
  const dot = token.indexOf(".");
  if (dot <= 0) return null;
  const encoded = token.slice(0, dot);
  const providedSig = token.slice(dot + 1);
  if (!encoded || !providedSig) return null;

  const expectedSig = signData(encoded);
  const a = Buffer.from(providedSig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  try {
    return JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as T;
  } catch {
    return null;
  }
}

export function createSession(account: UserAccount): string {
  const store = getStore();
  const now = Date.now();
  const exp = now + SESSION_MS;
  const claims: TokenClaims = {
    uid: account.id,
    email: account.email,
    firstName: account.firstName,
    lastName: account.lastName,
    phone: account.phone,
    userType: account.userType,
    role: account.role,
    rescueTeamId: account.rescueTeamId,
    emergencyContactName: account.emergencyContactName,
    emergencyContactPhone: account.emergencyContactPhone,
    latitude: account.latitude,
    longitude: account.longitude,
    exp,
  };
  const encoded = Buffer.from(JSON.stringify(claims), "utf8").toString("base64url");
  const token = `${encoded}.${signData(encoded)}`;

  store.sessions.set(token, {
    token,
    userId: account.id,
    createdAt: now,
    expiresAt: exp,
  });
  account.lastSeenAt = new Date(now).toISOString();
  return token;
}

function verifySignedToken(token: string): TokenClaims | null {
  const dot = token.indexOf(".");
  if (dot <= 0) return null;
  const encoded = token.slice(0, dot);
  const providedSig = token.slice(dot + 1);
  if (!encoded || !providedSig) return null;

  const expectedSig = signData(encoded);
  const a = Buffer.from(providedSig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as TokenClaims;
    if (!parsed || typeof parsed.email !== "string" || typeof parsed.exp !== "number") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function resolveUserFromToken(token: string | undefined | null): UserAccount {
  if (!token || !token.trim()) {
    throw new ApiError(401, "Please log in to continue.");
  }
  const store = getStore();
  const clean = token.trim();
  if (revokedTokens.has(clean)) {
    throw new ApiError(401, "Session expired. Please log in again.");
  }

  // First try stateless signed token verification (works across Vercel serverless instances)
  const claims = verifySignedToken(clean);
  if (claims) {
    if (Date.now() > claims.exp) {
      store.sessions.delete(clean);
      throw new ApiError(401, "Session expired. Please log in again.");
    }
    let account =
      store.accounts.find((u) => u.email === claims.email) ||
      store.accounts.find((u) => u.id === claims.uid);
    if (!account) {
      const now = new Date().toISOString();
      account = {
        id: store.accounts.some((u) => u.id === claims.uid)
          ? nextSeq(store, "account")
          : claims.uid,
        firstName: claims.firstName,
        lastName: claims.lastName,
        email: claims.email,
        phone: claims.phone,
        userType: claims.userType || "Citizen",
        role: claims.role || "CITIZEN",
        enabled: true,
        rescueTeamId: claims.rescueTeamId ?? null,
        passwordHash: "",
        emergencyContactName: claims.emergencyContactName ?? null,
        emergencyContactPhone: claims.emergencyContactPhone ?? null,
        latitude: claims.latitude ?? null,
        longitude: claims.longitude ?? null,
        lastSeenAt: now,
        createdAt: now,
      };
      if (account.id >= store.nextId.account) {
        store.nextId.account = account.id + 1;
      }
      store.accounts.push(account);
    }
    if (!account.enabled) {
      throw new ApiError(401, "This account has been disabled. Contact an administrator.");
    }
    return account;
  }

  // Fallback for legacy in-memory sessions
  const session = store.sessions.get(clean);
  if (!session) {
    throw new ApiError(401, "Session expired. Please log in again.");
  }
  if (Date.now() > session.expiresAt) {
    store.sessions.delete(clean);
    throw new ApiError(401, "Session expired. Please log in again.");
  }
  const account = store.accounts.find((u) => u.id === session.userId);
  if (!account) {
    throw new ApiError(401, "Account not found. Please log in again.");
  }
  if (!account.enabled) {
    throw new ApiError(401, "This account has been disabled. Contact an administrator.");
  }
  return account;
}

export function logoutToken(token: string | undefined | null): void {
  if (!token || !token.trim()) return;
  const clean = token.trim();
  revokedTokens.add(clean);
  getStore().sessions.delete(clean);
}

export function deleteSessionsForUser(userId: number): void {
  const store = getStore();
  for (const [tok, sess] of store.sessions.entries()) {
    if (sess.userId === userId) {
      revokedTokens.add(tok);
      store.sessions.delete(tok);
    }
  }
}

function normalizePath(rawPath: string): string | null {
  if (!rawPath || !rawPath.trim()) return null;
  try {
    let path = rawPath.split("?")[0];
    path = path.replace(/;[^/]*/g, "").replace(/\/{2,}/g, "/");
    const decoded = new URL(path, "http://localhost").pathname.replace(/\/{2,}/g, "/");
    if (decoded.length > 1 && decoded.endsWith("/")) {
      return decoded.slice(0, -1);
    }
    return decoded;
  } catch {
    return null;
  }
}

function isUnder(path: string, base: string): boolean {
  return path === base || path.startsWith(base + "/");
}

export function ruleFor(method: string, rawPath: string): AccessRule {
  const path = normalizePath(rawPath);
  if (!path) return "ADMIN";
  const verb = (method || "").toUpperCase();
  const read = verb === "GET" || verb === "HEAD";

  if (path === "/api/accounts/signup" || path === "/api/accounts/login") {
    return "PUBLIC";
  }
  if (isUnder(path, "/api/accounts")) {
    return "AUTHENTICATED";
  }
  if (isUnder(path, "/api/admin")) {
    return "ADMIN";
  }
  if (isUnder(path, "/api/rescuer")) {
    return "RESPONDER";
  }
  if (isUnder(path, "/api/rescue") || isUnder(path, "/api/dashboard")) {
    return "ADMIN";
  }
  if (isUnder(path, "/api/incidents")) {
    return read ? "AUTHENTICATED" : "ADMIN";
  }
  if (isUnder(path, "/api/sos")) {
    if (path === "/api/sos") {
      return verb === "POST" ? "AUTHENTICATED" : "ADMIN";
    }
    if (
      path === "/api/sos/mine" ||
      path === "/api/sos/rehydrate" ||
      /^\/api\/sos\/\d+\/cancel$/.test(path)
    ) {
      return "AUTHENTICATED";
    }
    return "ADMIN";
  }
  if (isUnder(path, "/api/nodes")) {
    return path === "/api/nodes" && read ? "ADMIN" : "AUTHENTICATED";
  }
  return "AUTHENTICATED";
}

export function permits(rule: AccessRule, role: UserRole | null): boolean {
  switch (rule) {
    case "PUBLIC":
      return true;
    case "AUTHENTICATED":
      return role !== null;
    case "RESPONDER":
      return role === "RESPONDER";
    case "ADMIN":
      return role === "ADMIN";
  }
}

export interface AuthedRequest extends Request {
  currentUser?: UserAccount;
}

export function authMiddleware(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.path.startsWith("/api")) {
    next();
    return;
  }
  if (req.method.toUpperCase() === "OPTIONS") {
    next();
    return;
  }
  const rule = ruleFor(req.method, req.originalUrl || req.path);
  if (rule === "PUBLIC") {
    next();
    return;
  }
  try {
    const token = req.header(TOKEN_HEADER);
    const user = resolveUserFromToken(token);
    if (!permits(rule, user.role)) {
      res.status(403).json({ message: "You do not have permission to access this resource." });
      return;
    }
    req.currentUser = user;
    next();
  } catch (err) {
    if (err instanceof ApiError) {
      res.status(err.status).json({ message: err.message });
      return;
    }
    res.status(401).json({ message: "Please log in to continue." });
  }
}

export function requireUser(req: AuthedRequest): UserAccount {
  if (!req.currentUser) {
    throw new ApiError(401, "Please log in to continue.");
  }
  return req.currentUser;
}

export function requireRole(req: AuthedRequest, role: UserRole): UserAccount {
  const user = requireUser(req);
  if (user.role !== role) {
    throw new ApiError(403, "You do not have permission to access this resource.");
  }
  return user;
}
