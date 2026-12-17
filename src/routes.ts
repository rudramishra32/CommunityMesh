import crypto from "node:crypto";
import { Router, type Response } from "express";
import bcrypt from "bcryptjs";
import {
  AuthedRequest,
  TOKEN_HEADER,
  checkLoginAllowed,
  createSession,
  deleteSessionsForUser,
  logoutToken,
  recordLoginFailure,
  recordLoginSuccess,
  requireRole,
  requireUser,
  signPayload,
  verifySignedPayload,
} from "./auth.js";
import { getStore, nextSeq, persistStore, recordActivity, recordTimelineEvent } from "./store.js";
import {
  ApiError,
  Incident,
  MeshHub,
  MeshMessage,
  NetworkNode,
  RescueAssignment,
  RescueTeam,
  SOS_STATUS_ORDER,
  SosAlert,
  SosStatus,
  UserAccount,
  UserRole,
  fullNameOf,
  isClosedSosStatus,
  nextSosStatus,
  parseSosStatus,
  sosLabel,
  sosStage,
} from "./types.js";

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function trimOrNull(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t : null;
}

function optNumber(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}

function validateLatLng(lat: number | null, lng: number | null): void {
  if (Number.isNaN(lat) || Number.isNaN(lng)) {
    throw new ApiError(400, "Invalid latitude or longitude.");
  }
  if ((lat === null) !== (lng === null)) {
    throw new ApiError(400, "Latitude and longitude must be provided together.");
  }
  if (lat !== null && (lat < -90 || lat > 90)) {
    throw new ApiError(400, "Latitude must be between -90 and 90.");
  }
  if (lng !== null && (lng < -180 || lng > 180)) {
    throw new ApiError(400, "Longitude must be between -180 and 180.");
  }
}

function accountDto(u: UserAccount, token: string | null = null) {
  return {
    id: u.id,
    firstName: u.firstName,
    lastName: u.lastName,
    email: u.email,
    phone: u.phone,
    userType: u.userType,
    role: u.role,
    emergencyContactName: u.emergencyContactName,
    emergencyContactPhone: u.emergencyContactPhone,
    latitude: u.latitude,
    longitude: u.longitude,
    token,
  };
}

function sosDto(a: SosAlert) {
  return {
    id: a.id,
    publicCode: a.publicCode,
    reporterId: a.reporterId,
    reporterName: a.reporterName,
    category: a.category,
    description: a.description,
    latitude: a.latitude,
    longitude: a.longitude,
    locationLabel: a.locationLabel,
    status: a.status,
    severity: a.severity,
    incidentId: a.incidentId,
    assignedTeamId: a.assignedTeamId,
    assignedTeamName: a.assignedTeamName,
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
    resolvedAt: a.resolvedAt,
  };
}

function actorLabel(role: string): string {
  if (role === "RESPONDER") return "Rescuer";
  if (role === "ADMIN") return "Dispatch";
  if (role === "CITIZEN") return "Requester";
  return "System";
}

function timelineFor(alert: SosAlert) {
  const store = getStore();
  const events = store.sosStatusEvents
    .filter((e) => e.sosAlertId === alert.id)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id - b.id);
  if (events.length === 0) {
    const derived = [
      { status: "RECEIVED", note: null, by: "Requester", at: alert.createdAt },
    ];
    if (alert.status !== "RECEIVED") {
      derived.push({
        status: alert.status,
        note: null,
        by: "Dispatch",
        at: alert.updatedAt || alert.createdAt,
      });
    }
    return derived;
  }
  return events.map((e) => ({
    status: e.status,
    note: e.note,
    by: actorLabel(e.actorRole),
    at: e.createdAt,
  }));
}

function trackingDto(alert: SosAlert) {
  const store = getStore();
  const assigned =
    alert.assignedTeamId != null &&
    alert.status !== "RECEIVED" &&
    alert.status !== "CANCELLED";
  let rescuer: { teamName: string | null; specialty: string | null } | null = null;
  if (assigned) {
    const team = store.teams.find((t) => t.id === alert.assignedTeamId);
    rescuer = team
      ? { teamName: team.name, specialty: team.specialty }
      : { teamName: alert.assignedTeamName, specialty: null };
  }
  const cancellable =
    alert.status === "RECEIVED" ||
    alert.status === "ASSIGNED" ||
    alert.status === "EN_ROUTE";
  return {
    id: alert.id,
    publicCode: alert.publicCode,
    category: alert.category,
    description: alert.description,
    locationLabel: alert.locationLabel,
    latitude: alert.latitude,
    longitude: alert.longitude,
    status: alert.status,
    severity: alert.severity,
    incidentId: alert.incidentId,
    rescuer,
    timeline: timelineFor(alert),
    cancellable,
    createdAt: alert.createdAt,
    updatedAt: alert.updatedAt,
    resolvedAt: alert.resolvedAt,
  };
}

function refreshIncidentCounts(incident: Incident): Incident {
  const store = getStore();
  incident.activeSosCount = store.sosAlerts.filter(
    (s) => s.incidentId === incident.id && !isClosedSosStatus(s.status)
  ).length;
  return incident;
}

function incidentDto(incident: Incident, isAdmin: boolean) {
  if (!isAdmin) {
    return {
      id: incident.id,
      title: incident.title,
      type: incident.type,
      sector: incident.sector,
      description: incident.description,
      severity: incident.severity,
      status: incident.status,
      latitude: incident.latitude,
      longitude: incident.longitude,
      activeSosCount: null,
      responseTeamCount: null,
      createdAt: incident.createdAt,
      updatedAt: incident.updatedAt,
    };
  }
  refreshIncidentCounts(incident);
  return { ...incident };
}

function teamDto(team: RescueTeam) {
  return { ...team };
}

function assignmentDto(assignment: RescueAssignment, severity: string) {
  return {
    id: assignment.id,
    sosAlertId: assignment.sosAlertId,
    sosPublicCode: assignment.sosPublicCode,
    teamId: assignment.teamId,
    teamName: assignment.teamName,
    category: assignment.category,
    notes: assignment.notes,
    status: assignment.status,
    severity,
    createdAt: assignment.createdAt,
    updatedAt: assignment.updatedAt,
  };
}

function nodeDto(node: NetworkNode) {
  return {
    id: node.id,
    nodeCode: node.nodeCode,
    displayName: node.displayName,
    nodeType: node.nodeType,
    ownerUserId: node.ownerUserId,
    latitude: node.latitude,
    longitude: node.longitude,
    status: node.status,
    lastSeenAt: node.lastSeenAt,
  };
}

function messageDto(msg: MeshMessage) {
  return { ...msg };
}

function adminUserDto(user: UserAccount) {
  const store = getStore();
  const team = user.rescueTeamId != null ? store.teams.find((t) => t.id === user.rescueTeamId) : null;
  return {
    id: user.id,
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
    phone: user.phone,
    role: user.role,
    enabled: user.enabled,
    rescueTeamId: user.rescueTeamId,
    rescueTeamName: team ? team.name : null,
    lastSeenAt: user.lastSeenAt,
    createdAt: user.createdAt,
  };
}

function parseId(raw: string | string[]): number {
  const value = Array.isArray(raw) ? raw[0] : raw;
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) {
    throw new ApiError(400, "Invalid identifier.");
  }
  return id;
}

function applyAssignmentStatus(
  assignment: RescueAssignment,
  status: SosStatus,
  note: string | null,
  actor: UserAccount
): void {
  const store = getStore();
  const now = new Date().toISOString();
  assignment.status = status;
  assignment.updatedAt = now;

  const alert = store.sosAlerts.find((a) => a.id === assignment.sosAlertId);
  if (alert) {
    alert.status = status;
    alert.updatedAt = now;
    if (status === "RESOLVED") {
      alert.resolvedAt = now;
    }
  }
  const team = store.teams.find((t) => t.id === assignment.teamId);
  if (team) {
    team.status = isClosedSosStatus(status) ? "AVAILABLE" : "DEPLOYED";
  }
  recordTimelineEvent(store, assignment.sosAlertId, status, note, actor.role);
  recordActivity(
    store,
    actor,
    "STATUS_CHANGED",
    "SOS",
    assignment.sosAlertId,
    `${assignment.sosPublicCode} set to ${status}`
  );
  persistStore(store);
}

function rescuerView(assignment: RescueAssignment, alert: SosAlert | undefined) {
  if (!alert) return null;
  const store = getStore();
  const open = !isClosedSosStatus(assignment.status);
  const requester = open ? store.accounts.find((u) => u.id === alert.reporterId) : undefined;
  return {
    assignmentId: assignment.id,
    sosAlertId: alert.id,
    publicCode: alert.publicCode,
    category: alert.category,
    severity: alert.severity,
    description: alert.description,
    locationLabel: alert.locationLabel,
    latitude: open ? alert.latitude : null,
    longitude: open ? alert.longitude : null,
    requesterName: alert.reporterName,
    requesterPhone: requester ? requester.phone : null,
    emergencyContactName: requester ? requester.emergencyContactName : null,
    emergencyContactPhone: requester ? requester.emergencyContactPhone : null,
    status: assignment.status,
    internalNotes: assignment.notes,
    open,
    timeline: timelineFor(alert),
    createdAt: assignment.createdAt,
    updatedAt: assignment.updatedAt,
  };
}

export function createApiRouter(hub: MeshHub): Router {
  const router = Router();

  const handle =
    (fn: (req: AuthedRequest, res: Response) => Promise<void> | void) =>
    async (req: AuthedRequest, res: Response) => {
      try {
        await fn(req, res);
      } catch (err) {
        if (err instanceof ApiError) {
          res.status(err.status).json({ message: err.message });
          return;
        }
        res.status(500).json({ message: "An unexpected error occurred." });
      }
    };

  /* -------------------- ACCOUNTS -------------------- */
  router.post(
    "/accounts/signup",
    handle((req, res) => {
      const store = getStore();
      const firstName = str(req.body?.firstName).trim();
      const lastName = str(req.body?.lastName).trim();
      const email = str(req.body?.email).trim().toLowerCase();
      const phone = str(req.body?.phone).trim();
      const password = str(req.body?.password);

      if (!firstName) throw new ApiError(400, "First name is required.");
      if (!lastName) throw new ApiError(400, "Last name is required.");
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new ApiError(400, "Email is invalid.");
      }
      if (!phone || phone.length > 32) {
        throw new ApiError(400, "Phone is required and must be 32 characters or fewer.");
      }
      if (password.length < 6 || password.length > 72) {
        throw new ApiError(400, "Password must be between 6 and 72 characters.");
      }
      if (store.accounts.some((u) => u.email === email)) {
        throw new ApiError(409, "This email already has an account. Please log in.");
      }

      const now = new Date().toISOString();
      const account: UserAccount = {
        id: nextSeq(store, "account"),
        firstName,
        lastName,
        email,
        phone,
        userType: "Citizen",
        role: "CITIZEN",
        enabled: true,
        rescueTeamId: null,
        passwordHash: bcrypt.hashSync(password, 10),
        emergencyContactName: null,
        emergencyContactPhone: null,
        latitude: null,
        longitude: null,
        lastSeenAt: now,
        createdAt: now,
      };
      store.accounts.push(account);
      const token = createSession(account);
      persistStore(store);
      res.status(201).json(accountDto(account, token));
    })
  );

  router.post(
    "/accounts/login",
    handle((req, res) => {
      const store = getStore();
      const email = str(req.body?.email).trim().toLowerCase();
      const password = str(req.body?.password);
      if (!email || !password) {
        throw new ApiError(400, "Email and password are required.");
      }
      checkLoginAllowed(email);
      const account = store.accounts.find((u) => u.email === email);
      if (!account || !bcrypt.compareSync(password, account.passwordHash)) {
        recordLoginFailure(email);
        throw new ApiError(401, "Email or password is incorrect.");
      }
      if (!account.enabled) {
        throw new ApiError(403, "This account has been disabled. Contact an administrator.");
      }
      recordLoginSuccess(email);
      const token = createSession(account);
      res.json(accountDto(account, token));
    })
  );

  router.post(
    "/accounts/logout",
    handle((req, res) => {
      logoutToken(req.header(TOKEN_HEADER));
      res.json({ message: "Logged out successfully." });
    })
  );

  router.get(
    "/accounts/me",
    handle((req, res) => {
      const user = requireUser(req);
      res.json(accountDto(user));
    })
  );

  router.put(
    "/accounts/me",
    handle((req, res) => {
      const user = requireUser(req);
      const lat = optNumber(req.body?.latitude);
      const lng = optNumber(req.body?.longitude);
      validateLatLng(lat, lng);

      const firstName = str(req.body?.firstName).trim();
      const lastName = str(req.body?.lastName).trim();
      const phone = str(req.body?.phone).trim();
      if (firstName) user.firstName = firstName;
      if (lastName) user.lastName = lastName;
      if (phone) {
        if (phone.length > 32) throw new ApiError(400, "Phone must be 32 characters or fewer.");
        user.phone = phone;
      }
      if (req.body?.emergencyContactName !== undefined) {
        const val = trimOrNull(req.body.emergencyContactName);
        if (val && val.length > 120) {
          throw new ApiError(400, "Emergency contact name must be 120 characters or fewer.");
        }
        user.emergencyContactName = val;
      }
      if (req.body?.emergencyContactPhone !== undefined) {
        const val = trimOrNull(req.body.emergencyContactPhone);
        if (val && val.length > 32) {
          throw new ApiError(400, "Emergency contact phone must be 32 characters or fewer.");
        }
        user.emergencyContactPhone = val;
      }
      if (lat !== null) user.latitude = lat;
      if (lng !== null) user.longitude = lng;

      persistStore();
      res.json(accountDto(user));
    })
  );

  /* -------------------- SOS -------------------- */
  router.post(
    "/sos",
    handle((req, res) => {
      const store = getStore();
      const reporter = requireUser(req);
      const category = str(req.body?.category).trim();
      if (!category || category.length > 80) {
        throw new ApiError(400, "Emergency category is required (max 80 characters).");
      }
      const description = trimOrNull(req.body?.description);
      if (description && description.length > 1000) {
        throw new ApiError(400, "Description must be 1000 characters or fewer.");
      }
      const locationLabel = trimOrNull(req.body?.locationLabel);
      if (locationLabel && locationLabel.length > 200) {
        throw new ApiError(400, "Location label must be 200 characters or fewer.");
      }
      const severityRaw = trimOrNull(req.body?.severity);
      const severity = severityRaw ? severityRaw.toUpperCase() : "HIGH";
      if (!["CRITICAL", "HIGH", "MEDIUM", "LOW"].includes(severity)) {
        throw new ApiError(400, "Invalid SOS severity.");
      }
      const lat = optNumber(req.body?.latitude);
      const lng = optNumber(req.body?.longitude);
      validateLatLng(lat, lng);

      let incidentId: number | null = null;
      if (req.body?.incidentId !== undefined && req.body?.incidentId !== null && req.body?.incidentId !== "") {
        incidentId = parseId(String(req.body.incidentId));
        const incident = store.incidents.find((i) => i.id === incidentId);
        if (!incident) throw new ApiError(404, "Linked incident was not found.");
        if (incident.status === "RESOLVED" || incident.status === "ARCHIVED") {
          throw new ApiError(409, "SOS alerts cannot be linked to a closed incident.");
        }
      }

      const now = new Date().toISOString();
      const alert: SosAlert = {
        id: nextSeq(store, "sos"),
        publicCode: "CM-" + crypto.randomUUID().slice(0, 8).toUpperCase(),
        reporterId: reporter.id,
        reporterName: fullNameOf(reporter),
        category,
        description,
        latitude: lat !== null ? lat : reporter.latitude,
        longitude: lng !== null ? lng : reporter.longitude,
        locationLabel,
        status: "RECEIVED",
        severity,
        incidentId,
        assignedTeamId: null,
        assignedTeamName: null,
        createdAt: now,
        updatedAt: now,
        resolvedAt: null,
      };
      store.sosAlerts.push(alert);

      if (incidentId !== null) {
        const incident = store.incidents.find((i) => i.id === incidentId);
        if (incident) refreshIncidentCounts(incident);
      }
      recordTimelineEvent(store, alert.id, "RECEIVED", null, reporter.role, now);
      recordActivity(store, reporter, "SOS_CREATED", "SOS", alert.id, `${alert.publicCode} (${alert.category})`);
      persistStore(store);
      const syncToken = signPayload({
        type: "sos-receipt",
        alert,
        reporter: {
          firstName: reporter.firstName,
          lastName: reporter.lastName,
          email: reporter.email,
          phone: reporter.phone,
          userType: reporter.userType,
          role: reporter.role,
        },
      });
      res.status(201).json({ ...sosDto(alert), syncToken });
    })
  );

  router.post(
    "/sos/rehydrate",
    handle((req, res) => {
      requireUser(req);
      const store = getStore();
      const rawReceipts = Array.isArray(req.body?.receipts) ? req.body.receipts.slice(0, 25) : [];
      let rehydratedCount = 0;

      for (const token of rawReceipts) {
        if (typeof token !== "string") continue;
        const payload = verifySignedPayload<{
          type?: string;
          alert?: Partial<SosAlert>;
          reporter?: Partial<UserAccount>;
        }>(token);
        if (!payload || payload.type !== "sos-receipt" || !payload.alert) continue;

        const src = payload.alert;
        const publicCode = str(src.publicCode).trim();
        const category = str(src.category).trim();
        if (!publicCode || !category) continue;
        if (store.sosAlerts.some((a) => a.publicCode === publicCode)) continue;

        const reporterEmail = str(payload.reporter?.email).trim().toLowerCase();
        let reporter = reporterEmail
          ? store.accounts.find((u) => u.email === reporterEmail)
          : undefined;
        if (!reporter && reporterEmail) {
          const now = new Date().toISOString();
          reporter = {
            id: nextSeq(store, "account"),
            firstName: str(payload.reporter?.firstName).trim() || "Community",
            lastName: str(payload.reporter?.lastName).trim() || "Member",
            email: reporterEmail,
            phone: str(payload.reporter?.phone).trim() || "0000000000",
            userType: str(payload.reporter?.userType).trim() || "Citizen",
            role: (payload.reporter?.role as UserRole) || "CITIZEN",
            enabled: true,
            rescueTeamId: null,
            passwordHash: "",
            emergencyContactName: null,
            emergencyContactPhone: null,
            latitude: null,
            longitude: null,
            lastSeenAt: now,
            createdAt: now,
          };
          store.accounts.push(reporter);
        }
        if (!reporter) continue;

        const linkedIncident =
          typeof src.incidentId === "number"
            ? store.incidents.find((i) => i.id === src.incidentId)
            : undefined;
        const createdAt = str(src.createdAt) || new Date().toISOString();
        const alert: SosAlert = {
          id: nextSeq(store, "sos"),
          publicCode,
          reporterId: reporter.id,
          reporterName: str(src.reporterName).trim() || fullNameOf(reporter),
          category,
          description: src.description ?? null,
          latitude: typeof src.latitude === "number" ? src.latitude : null,
          longitude: typeof src.longitude === "number" ? src.longitude : null,
          locationLabel: src.locationLabel ?? null,
          status: parseSosStatus(src.status) || "RECEIVED",
          severity: str(src.severity).trim().toUpperCase() || "HIGH",
          incidentId: linkedIncident ? linkedIncident.id : null,
          assignedTeamId: null,
          assignedTeamName: null,
          createdAt,
          updatedAt: str(src.updatedAt) || createdAt,
          resolvedAt: src.resolvedAt ?? null,
        };
        store.sosAlerts.push(alert);
        if (linkedIncident) refreshIncidentCounts(linkedIncident);
        recordTimelineEvent(store, alert.id, "RECEIVED", null, reporter.role, createdAt);
        recordActivity(store, reporter, "SOS_CREATED", "SOS", alert.id, `${alert.publicCode} (${alert.category})`);
        rehydratedCount++;
      }

      if (rehydratedCount > 0) {
        persistStore(store);
      }
      res.json({ rehydratedCount });
    })
  );

  router.get(
    "/sos",
    handle((req, res) => {
      requireRole(req, "ADMIN");
      const store = getStore();
      const list = [...store.sosAlerts].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id);
      res.json(list.map(sosDto));
    })
  );

  router.get(
    "/sos/active",
    handle((req, res) => {
      requireRole(req, "ADMIN");
      const store = getStore();
      const list = store.sosAlerts
        .filter((a) => !isClosedSosStatus(a.status))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id);
      res.json(list.map(sosDto));
    })
  );

  router.get(
    "/sos/mine",
    handle((req, res) => {
      const user = requireUser(req);
      const store = getStore();
      const list = store.sosAlerts
        .filter((a) => a.reporterId === user.id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id);
      res.json(list.map(trackingDto));
    })
  );

  router.get(
    "/sos/:id",
    handle((req, res) => {
      requireRole(req, "ADMIN");
      const id = parseId(req.params.id);
      const alert = getStore().sosAlerts.find((a) => a.id === id);
      if (!alert) throw new ApiError(404, "SOS alert not found.");
      res.json(sosDto(alert));
    })
  );

  function applyAdminSosStatus(alert: SosAlert, target: SosStatus, actor: UserAccount) {
    const store = getStore();
    if (target === alert.status) return sosDto(alert);
    if (isClosedSosStatus(alert.status)) {
      throw new ApiError(409, "This request is already closed.");
    }
    const openAssignment = store.assignments.find(
      (a) => a.sosAlertId === alert.id && !isClosedSosStatus(a.status)
    );
    if (openAssignment) {
      throw new ApiError(409, "This request has an assigned rescue team. Update the assignment status instead.");
    }
    if (target !== "CANCELLED" && target !== "RESOLVED") {
      throw new ApiError(409, "Assign a rescue team to move this request forward.");
    }
    const now = new Date().toISOString();
    alert.status = target;
    alert.updatedAt = now;
    if (target === "RESOLVED") alert.resolvedAt = now;
    recordTimelineEvent(store, alert.id, target, null, actor.role, now);
    recordActivity(store, actor, "STATUS_CHANGED", "SOS", alert.id, `${alert.publicCode} set to ${target}`);
    persistStore(store);
    return sosDto(alert);
  }

  router.put(
    "/sos/:id/status",
    handle((req, res) => {
      const admin = requireRole(req, "ADMIN");
      const id = parseId(req.params.id);
      const alert = getStore().sosAlerts.find((a) => a.id === id);
      if (!alert) throw new ApiError(404, "SOS alert not found.");
      const status = parseSosStatus(req.body?.status);
      if (!status) throw new ApiError(400, "Invalid SOS status.");
      res.json(applyAdminSosStatus(alert, status, admin));
    })
  );

  router.post(
    "/sos/:id/advance",
    handle((req, res) => {
      const admin = requireRole(req, "ADMIN");
      const id = parseId(req.params.id);
      const alert = getStore().sosAlerts.find((a) => a.id === id);
      if (!alert) throw new ApiError(404, "SOS alert not found.");
      res.json(applyAdminSosStatus(alert, nextSosStatus(alert.status), admin));
    })
  );

  router.post(
    "/sos/:id/cancel",
    handle((req, res) => {
      const user = requireUser(req);
      const store = getStore();
      const id = parseId(req.params.id);
      const alert = store.sosAlerts.find((a) => a.id === id && a.reporterId === user.id);
      if (!alert) throw new ApiError(404, "SOS alert not found.");
      if (isClosedSosStatus(alert.status)) {
        throw new ApiError(409, "This request is already closed.");
      }
      if (alert.status === "IN_PROGRESS") {
        throw new ApiError(
          409,
          "Rescue is already in progress. Contact your rescuer or an administrator to close this request."
        );
      }
      const now = new Date().toISOString();
      const openAssignment = store.assignments
        .filter((a) => a.sosAlertId === id && !isClosedSosStatus(a.status))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
      if (openAssignment) {
        openAssignment.status = "CANCELLED";
        openAssignment.updatedAt = now;
        const team = store.teams.find((t) => t.id === openAssignment.teamId);
        if (team && team.status.toUpperCase() === "DEPLOYED") {
          team.status = "AVAILABLE";
        }
      }
      alert.status = "CANCELLED";
      alert.updatedAt = now;
      recordTimelineEvent(store, id, "CANCELLED", "Cancelled by the requester.", user.role, now);
      recordActivity(store, user, "SOS_CANCELLED", "SOS", id, `${alert.publicCode} cancelled by requester`);
      persistStore(store);
      res.json(trackingDto(alert));
    })
  );

  /* -------------------- INCIDENTS -------------------- */
  router.post(
    "/incidents",
    handle((req, res) => {
      const admin = requireRole(req, "ADMIN");
      const store = getStore();
      const title = str(req.body?.title).trim();
      const type = str(req.body?.type).trim().toUpperCase();
      const sector = str(req.body?.sector).trim();
      if (!title || title.length > 160) throw new ApiError(400, "Title is required.");
      if (!type || type.length > 50) throw new ApiError(400, "Type is required.");
      if (!sector || sector.length > 160) throw new ApiError(400, "Sector is required.");
      const description = trimOrNull(req.body?.description);
      const severityRaw = trimOrNull(req.body?.severity);
      const severity = severityRaw ? severityRaw.toUpperCase() : "HIGH";
      if (!["CRITICAL", "HIGH", "MEDIUM", "LOW"].includes(severity)) {
        throw new ApiError(400, "Invalid incident severity.");
      }
      const lat = optNumber(req.body?.latitude);
      const lng = optNumber(req.body?.longitude);
      validateLatLng(lat, lng);

      const now = new Date().toISOString();
      const incident: Incident = {
        id: nextSeq(store, "incident"),
        title,
        type,
        sector,
        description,
        severity,
        status: "ACTIVE",
        latitude: lat,
        longitude: lng,
        activeSosCount: 0,
        responseTeamCount: 0,
        createdAt: now,
        updatedAt: now,
      };
      store.incidents.push(incident);
      recordActivity(store, admin, "INCIDENT_CREATED", "INCIDENT", incident.id, incident.title);
      persistStore(store);
      res.status(201).json(incidentDto(incident, true));
    })
  );

  router.get(
    "/incidents",
    handle((req, res) => {
      const user = requireUser(req);
      const isAdmin = user.role === "ADMIN";
      const typeFilter = str(req.query.type).trim();
      const store = getStore();
      let list = [...store.incidents].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id);
      if (typeFilter && typeFilter.toLowerCase() !== "all") {
        list = list.filter((i) => i.type.toLowerCase() === typeFilter.toLowerCase());
      }
      if (!isAdmin) {
        list = list.filter((i) => i.status.toUpperCase() !== "ARCHIVED");
      }
      res.json(list.map((i) => incidentDto(i, isAdmin)));
    })
  );

  router.get(
    "/incidents/:id",
    handle((req, res) => {
      const user = requireUser(req);
      const isAdmin = user.role === "ADMIN";
      const id = parseId(req.params.id);
      const incident = getStore().incidents.find((i) => i.id === id);
      if (!incident) throw new ApiError(404, "Incident not found.");
      if (!isAdmin && incident.status.toUpperCase() === "ARCHIVED") {
        throw new ApiError(404, "Incident not found.");
      }
      res.json(incidentDto(incident, isAdmin));
    })
  );

  router.put(
    "/incidents/:id",
    handle((req, res) => {
      const admin = requireRole(req, "ADMIN");
      const id = parseId(req.params.id);
      const incident = getStore().incidents.find((i) => i.id === id);
      if (!incident) throw new ApiError(404, "Incident not found.");
      const lat = optNumber(req.body?.latitude);
      const lng = optNumber(req.body?.longitude);
      validateLatLng(lat, lng);

      const title = str(req.body?.title).trim();
      const type = str(req.body?.type).trim();
      const sector = str(req.body?.sector).trim();
      if (title) incident.title = title;
      if (type) incident.type = type.toUpperCase();
      if (sector) incident.sector = sector;
      if (req.body?.description !== undefined) incident.description = trimOrNull(req.body.description);
      const sev = str(req.body?.severity).trim().toUpperCase();
      if (sev) {
        if (!["CRITICAL", "HIGH", "MEDIUM", "LOW"].includes(sev)) {
          throw new ApiError(400, "Invalid incident severity.");
        }
        incident.severity = sev;
      }
      const status = str(req.body?.status).trim().toUpperCase();
      if (status) {
        if (!["ACTIVE", "IN_PROGRESS", "RESOLVED", "ARCHIVED"].includes(status)) {
          throw new ApiError(400, "Invalid incident status.");
        }
        incident.status = status;
      }
      if (lat !== null) incident.latitude = lat;
      if (lng !== null) incident.longitude = lng;
      incident.updatedAt = new Date().toISOString();
      recordActivity(
        getStore(),
        admin,
        "INCIDENT_UPDATED",
        "INCIDENT",
        incident.id,
        `${incident.title} (${incident.status})`
      );
      persistStore();
      res.json(incidentDto(incident, true));
    })
  );

  router.delete(
    "/incidents/:id",
    handle((req, res) => {
      const admin = requireRole(req, "ADMIN");
      const id = parseId(req.params.id);
      const incident = getStore().incidents.find((i) => i.id === id);
      if (!incident) throw new ApiError(404, "Incident not found.");
      incident.status = "ARCHIVED";
      incident.updatedAt = new Date().toISOString();
      recordActivity(getStore(), admin, "INCIDENT_ARCHIVED", "INCIDENT", incident.id, incident.title);
      persistStore();
      res.json({ message: "Incident archived." });
    })
  );

  /* -------------------- RESCUE (ADMIN) -------------------- */
  router.post(
    "/rescue/teams",
    handle((req, res) => {
      const admin = requireRole(req, "ADMIN");
      const store = getStore();
      const name = str(req.body?.name).trim();
      const specialty = str(req.body?.specialty).trim();
      if (!name || name.length > 120) throw new ApiError(400, "Team name is required.");
      if (!specialty || specialty.length > 120) throw new ApiError(400, "Specialty is required.");
      const lat = optNumber(req.body?.latitude);
      const lng = optNumber(req.body?.longitude);
      validateLatLng(lat, lng);
      const members =
        req.body?.memberCount == null ? 4 : Number(req.body.memberCount);
      if (!Number.isInteger(members) || members < 1 || members > 100) {
        throw new ApiError(400, "Team size must be between 1 and 100.");
      }
      if (store.teams.some((t) => t.name.toLowerCase() === name.toLowerCase())) {
        throw new ApiError(409, "A team with this name already exists.");
      }
      const team: RescueTeam = {
        id: nextSeq(store, "team"),
        name,
        specialty,
        status: "AVAILABLE",
        latitude: lat,
        longitude: lng,
        memberCount: members,
      };
      store.teams.push(team);
      recordActivity(store, admin, "TEAM_REGISTERED", "TEAM", team.id, team.name);
      persistStore(store);
      res.status(201).json(teamDto(team));
    })
  );

  router.get(
    "/rescue/teams",
    handle((req, res) => {
      requireRole(req, "ADMIN");
      const list = [...getStore().teams].sort((a, b) => a.name.localeCompare(b.name));
      res.json(list.map(teamDto));
    })
  );

  function requireTeamFree(team: RescueTeam): void {
    if (team.status.toUpperCase() === "DEPLOYED") {
      throw new ApiError(409, "This rescue team is already deployed.");
    }
    if (team.status.toUpperCase() === "OFFLINE") {
      throw new ApiError(409, "This rescue team is offline.");
    }
  }

  router.post(
    "/rescue/assign",
    handle((req, res) => {
      const admin = requireRole(req, "ADMIN");
      const store = getStore();
      const sosAlertId = Number(req.body?.sosAlertId);
      const teamId = Number(req.body?.teamId);
      if (!sosAlertId || !teamId) {
        throw new ApiError(400, "SOS alert id and team id are required.");
      }
      const alert = store.sosAlerts.find((a) => a.id === sosAlertId);
      if (!alert) throw new ApiError(404, "SOS alert not found.");
      const team = store.teams.find((t) => t.id === teamId);
      if (!team) throw new ApiError(404, "Rescue team not found.");
      if (isClosedSosStatus(alert.status)) {
        throw new ApiError(409, "Closed SOS alerts cannot be assigned.");
      }
      const activeExists = store.assignments.some(
        (a) => a.sosAlertId === alert.id && !isClosedSosStatus(a.status)
      );
      if (activeExists) {
        throw new ApiError(409, "This SOS alert already has an active rescue assignment.");
      }
      requireTeamFree(team);

      const now = new Date().toISOString();
      alert.assignedTeamId = team.id;
      alert.assignedTeamName = team.name;
      alert.status = "ASSIGNED";
      alert.updatedAt = now;
      team.status = "DEPLOYED";

      if (alert.incidentId != null) {
        const incident = store.incidents.find((i) => i.id === alert.incidentId);
        if (incident) incident.responseTeamCount += 1;
      }

      const assignment: RescueAssignment = {
        id: nextSeq(store, "assignment"),
        sosAlertId: alert.id,
        sosPublicCode: alert.publicCode,
        teamId: team.id,
        teamName: team.name,
        category: alert.category,
        notes: trimOrNull(req.body?.notes),
        status: "ASSIGNED",
        createdAt: now,
        updatedAt: now,
      };
      store.assignments.push(assignment);
      recordTimelineEvent(store, alert.id, "ASSIGNED", null, admin.role, now);
      recordActivity(store, admin, "ASSIGNED", "SOS", alert.id, `${alert.publicCode} assigned to ${team.name}`);
      persistStore(store);
      res.json(assignmentDto(assignment, alert.severity));
    })
  );

  router.get(
    "/rescue/assignments",
    handle((req, res) => {
      requireRole(req, "ADMIN");
      const store = getStore();
      const list = [...store.assignments].sort(
        (a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id
      );
      res.json(
        list.map((a) => {
          const sev = store.sosAlerts.find((s) => s.id === a.sosAlertId)?.severity ?? "HIGH";
          return assignmentDto(a, sev);
        })
      );
    })
  );

  router.put(
    "/rescue/assignments/:id/status",
    handle((req, res) => {
      const admin = requireRole(req, "ADMIN");
      const store = getStore();
      const id = parseId(req.params.id);
      const assignment = store.assignments.find((a) => a.id === id);
      if (!assignment) throw new ApiError(404, "Assignment not found.");
      const status = parseSosStatus(req.body?.status);
      if (!status) throw new ApiError(400, "Invalid assignment status.");
      const sev = store.sosAlerts.find((s) => s.id === assignment.sosAlertId)?.severity ?? "HIGH";
      if (status === assignment.status) {
        res.json(assignmentDto(assignment, sev));
        return;
      }
      if (isClosedSosStatus(assignment.status)) {
        throw new ApiError(409, "This assignment is already closed.");
      }
      const allowed = status === "CANCELLED" || sosStage(status) > sosStage(assignment.status);
      if (!allowed) {
        throw new ApiError(409, "Assignment status cannot move backwards.");
      }
      applyAssignmentStatus(assignment, status, trimOrNull(req.body?.note), admin);
      res.json(assignmentDto(assignment, sev));
    })
  );

  router.post(
    "/rescue/assignments/:id/advance",
    handle((req, res) => {
      const admin = requireRole(req, "ADMIN");
      const store = getStore();
      const id = parseId(req.params.id);
      const assignment = store.assignments.find((a) => a.id === id);
      if (!assignment) throw new ApiError(404, "Assignment not found.");
      if (isClosedSosStatus(assignment.status)) {
        throw new ApiError(409, "This assignment is already closed.");
      }
      applyAssignmentStatus(assignment, nextSosStatus(assignment.status), null, admin);
      const sev = store.sosAlerts.find((s) => s.id === assignment.sosAlertId)?.severity ?? "HIGH";
      res.json(assignmentDto(assignment, sev));
    })
  );

  router.post(
    "/rescue/assignments/:id/reassign",
    handle((req, res) => {
      const admin = requireRole(req, "ADMIN");
      const store = getStore();
      const id = parseId(req.params.id);
      const assignment = store.assignments.find((a) => a.id === id);
      if (!assignment) throw new ApiError(404, "Assignment not found.");
      if (isClosedSosStatus(assignment.status)) {
        throw new ApiError(409, "Closed assignments cannot be reassigned.");
      }
      const teamId = Number(req.body?.teamId);
      const newTeam = store.teams.find((t) => t.id === teamId);
      if (!newTeam) throw new ApiError(404, "Rescue team not found.");
      if (newTeam.id === assignment.teamId) {
        throw new ApiError(409, "This request is already assigned to that team.");
      }
      requireTeamFree(newTeam);
      const alert = store.sosAlerts.find((a) => a.id === assignment.sosAlertId);
      if (!alert) throw new ApiError(404, "SOS alert not found.");

      const previousTeam = assignment.teamName;
      const oldTeam = store.teams.find((t) => t.id === assignment.teamId);
      if (oldTeam) oldTeam.status = "AVAILABLE";
      newTeam.status = "DEPLOYED";

      const now = new Date().toISOString();
      assignment.teamId = newTeam.id;
      assignment.teamName = newTeam.name;
      assignment.status = "ASSIGNED";
      assignment.updatedAt = now;
      const notes = trimOrNull(req.body?.notes);
      if (notes) assignment.notes = notes;

      alert.assignedTeamId = newTeam.id;
      alert.assignedTeamName = newTeam.name;
      alert.status = "ASSIGNED";
      alert.updatedAt = now;

      recordTimelineEvent(store, alert.id, "ASSIGNED", "A different rescue team has been assigned.", admin.role, now);
      recordActivity(
        store,
        admin,
        "REASSIGNED",
        "SOS",
        alert.id,
        `${alert.publicCode}: ${previousTeam} -> ${newTeam.name}`
      );
      persistStore(store);
      res.json(assignmentDto(assignment, alert.severity));
    })
  );

  /* -------------------- RESCUER -------------------- */
  router.get(
    "/rescuer/me",
    handle((req, res) => {
      const user = requireRole(req, "RESPONDER");
      const store = getStore();
      const team = user.rescueTeamId != null ? store.teams.find((t) => t.id === user.rescueTeamId) ?? null : null;
      let activeCount = 0;
      let completedCount = 0;
      let cancelledCount = 0;
      let totalMinutes = 0;
      if (team) {
        for (const a of store.assignments.filter((item) => item.teamId === team.id)) {
          if (a.status === "RESOLVED") {
            completedCount++;
            totalMinutes += (Date.parse(a.updatedAt) - Date.parse(a.createdAt)) / 60_000;
          } else if (a.status === "CANCELLED") {
            cancelledCount++;
          } else {
            activeCount++;
          }
        }
      }
      res.json({
        name: fullNameOf(user),
        team: team ? teamDto(team) : null,
        activeCount,
        completedCount,
        cancelledCount,
        averageResolutionMinutes: completedCount === 0 ? null : totalMinutes / completedCount,
      });
    })
  );

  router.get(
    "/rescuer/assignments",
    handle((req, res) => {
      const user = requireRole(req, "RESPONDER");
      if (user.rescueTeamId == null) {
        res.json([]);
        return;
      }
      const store = getStore();
      const mine = store.assignments
        .filter((a) => a.teamId === user.rescueTeamId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id);
      res.json(
        mine
          .map((a) => rescuerView(a, store.sosAlerts.find((s) => s.id === a.sosAlertId)))
          .filter(Boolean)
      );
    })
  );

  router.put(
    "/rescuer/assignments/:id/status",
    handle((req, res) => {
      const user = requireRole(req, "RESPONDER");
      const store = getStore();
      const id = parseId(req.params.id);
      const assignment = store.assignments.find(
        (a) => a.id === id && user.rescueTeamId != null && a.teamId === user.rescueTeamId
      );
      if (!assignment) throw new ApiError(404, "Assignment not found.");

      const statusText = str(req.body?.status).trim();
      const noteText = trimOrNull(req.body?.note);
      const lat = optNumber(req.body?.latitude);
      const lng = optNumber(req.body?.longitude);
      validateLatLng(lat, lng);
      const hasStatus = statusText !== "";
      const hasNote = noteText !== null;
      const hasLocation = lat !== null || lng !== null;

      if (!hasStatus && !hasNote && !hasLocation) {
        throw new ApiError(400, "Provide a status, a note, or a location update.");
      }
      if (isClosedSosStatus(assignment.status)) {
        throw new ApiError(409, "This request is already closed.");
      }
      if (hasStatus) {
        const target = parseSosStatus(statusText);
        if (!target) throw new ApiError(400, "Invalid assignment status.");
        const expectedNext = nextSosStatus(assignment.status);
        if (target !== expectedNext) {
          throw new ApiError(
            409,
            `You can only move this request to its next step: ${sosLabel(expectedNext)}.`
          );
        }
        applyAssignmentStatus(assignment, target, noteText, user);
      } else if (hasNote) {
        recordTimelineEvent(store, assignment.sosAlertId, assignment.status, noteText, user.role);
        recordActivity(
          store,
          user,
          "NOTE_ADDED",
          "SOS",
          assignment.sosAlertId,
          `${assignment.sosPublicCode} progress note`
        );
      }
      if (hasLocation) {
        const team = store.teams.find((t) => t.id === assignment.teamId);
        if (team) {
          team.latitude = lat;
          team.longitude = lng;
        }
      }
      persistStore(store);
      const alert = store.sosAlerts.find((s) => s.id === assignment.sosAlertId);
      res.json(rescuerView(assignment, alert));
    })
  );

  router.put(
    "/rescuer/availability",
    handle((req, res) => {
      const user = requireRole(req, "RESPONDER");
      const store = getStore();
      const team = user.rescueTeamId != null ? store.teams.find((t) => t.id === user.rescueTeamId) : null;
      if (!team) {
        throw new ApiError(409, "Your account is not linked to a rescue team yet. Ask an administrator.");
      }
      const status = str(req.body?.status).trim().toUpperCase();
      if (status !== "AVAILABLE" && status !== "OFFLINE") {
        throw new ApiError(400, "Availability must be AVAILABLE or OFFLINE.");
      }
      if (team.status.toUpperCase() === "DEPLOYED") {
        throw new ApiError(409, "You have an active assignment. Complete it before changing availability.");
      }
      team.status = status;
      recordActivity(store, user, "AVAILABILITY_CHANGED", "TEAM", team.id, `${team.name} is now ${status}`);
      persistStore(store);
      res.json(teamDto(team));
    })
  );

  router.put(
    "/rescuer/location",
    handle((req, res) => {
      const user = requireRole(req, "RESPONDER");
      const store = getStore();
      const team = user.rescueTeamId != null ? store.teams.find((t) => t.id === user.rescueTeamId) : null;
      if (!team) {
        throw new ApiError(409, "Your account is not linked to a rescue team yet. Ask an administrator.");
      }
      const lat = optNumber(req.body?.latitude);
      const lng = optNumber(req.body?.longitude);
      if (lat === null || lng === null) {
        throw new ApiError(400, "Latitude and longitude are required.");
      }
      validateLatLng(lat, lng);
      team.latitude = lat;
      team.longitude = lng;
      persistStore(store);
      res.json(teamDto(team));
    })
  );

  /* -------------------- MESH -------------------- */
  router.get(
    "/mesh/messages",
    handle((req, res) => {
      requireUser(req);
      const latest = getStore().meshMessages.slice(-100);
      res.json(latest.map(messageDto));
    })
  );

  router.post(
    "/mesh/messages",
    handle((req, res) => {
      const sender = requireUser(req);
      const store = getStore();
      const content = str(req.body?.content).trim();
      if (!content || content.length > 1000) {
        throw new ApiError(400, "Message must contain 1 to 1000 characters.");
      }
      const msg: MeshMessage = {
        id: nextSeq(store, "message"),
        senderId: sender.id,
        senderName: fullNameOf(sender),
        content,
        deliveryStatus: hub.connectedCount() > 0 ? "DELIVERED" : "STORED",
        hopCount: 1,
        createdAt: new Date().toISOString(),
      };
      store.meshMessages.push(msg);
      persistStore(store);
      const out = messageDto(msg);
      hub.broadcast(out);
      res.status(201).json(out);
    })
  );

  router.get(
    "/mesh/status",
    handle((req, res) => {
      requireUser(req);
      res.json({
        connectedClients: hub.connectedCount(),
        channel: "/ws/mesh",
      });
    })
  );

  /* -------------------- NODES -------------------- */
  router.post(
    "/nodes",
    handle((req, res) => {
      const user = requireUser(req);
      const store = getStore();
      const displayName = str(req.body?.displayName).trim();
      if (!displayName || displayName.length > 120) {
        throw new ApiError(400, "Display name is required (max 120 characters).");
      }
      const lat = optNumber(req.body?.latitude);
      const lng = optNumber(req.body?.longitude);
      validateLatLng(lat, lng);
      const nodeType = (trimOrNull(req.body?.nodeType) || "DEVICE").toUpperCase();
      const now = new Date().toISOString();
      const node: NetworkNode = {
        id: nextSeq(store, "node"),
        nodeCode: "NODE-" + crypto.randomUUID().slice(0, 8).toUpperCase(),
        displayName,
        nodeType,
        ownerUserId: user.id,
        latitude: lat !== null ? lat : user.latitude,
        longitude: lng !== null ? lng : user.longitude,
        status: "ONLINE",
        lastSeenAt: now,
        createdAt: now,
      };
      store.nodes.push(node);
      persistStore(store);
      res.status(201).json(nodeDto(node));
    })
  );

  router.get(
    "/nodes",
    handle((req, res) => {
      requireRole(req, "ADMIN");
      const list = [...getStore().nodes].sort(
        (a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id
      );
      res.json(list.map(nodeDto));
    })
  );

  router.post(
    "/nodes/:id/heartbeat",
    handle((req, res) => {
      const user = requireUser(req);
      const id = parseId(req.params.id);
      const node = getStore().nodes.find((n) => n.id === id);
      if (!node) throw new ApiError(404, "Network node not found.");
      if (node.ownerUserId !== user.id && user.role !== "ADMIN") {
        throw new ApiError(403, "Only the node owner or an administrator can update this node.");
      }
      const lat = optNumber(req.body?.latitude);
      const lng = optNumber(req.body?.longitude);
      validateLatLng(lat, lng);
      if (lat !== null) node.latitude = lat;
      if (lng !== null) node.longitude = lng;
      const status = trimOrNull(req.body?.status);
      if (status) {
        const upper = status.toUpperCase();
        if (!["ONLINE", "OFFLINE", "MAINTENANCE"].includes(upper)) {
          throw new ApiError(400, "Invalid network node status.");
        }
        node.status = upper;
      } else {
        node.status = "ONLINE";
      }
      node.lastSeenAt = new Date().toISOString();
      persistStore();
      res.json(nodeDto(node));
    })
  );

  /* -------------------- DASHBOARD & MAP -------------------- */
  router.get(
    "/dashboard",
    handle((req, res) => {
      requireRole(req, "ADMIN");
      const store = getStore();
      const activeIncidents = store.incidents.filter(
        (i) => i.status.toUpperCase() !== "ARCHIVED" && i.status.toUpperCase() !== "RESOLVED"
      ).length;
      const resolvedIncidents = store.incidents.filter((i) => i.status.toUpperCase() === "RESOLVED").length;
      const activeSos = store.sosAlerts.filter((a) => !isClosedSosStatus(a.status)).length;
      const received = store.sosAlerts.filter((a) => a.status === "RECEIVED").length;
      const assigned = store.sosAlerts.filter((a) => a.status === "ASSIGNED").length;
      const enRoute = store.sosAlerts.filter((a) => a.status === "EN_ROUTE").length;
      const inProgress = store.sosAlerts.filter((a) => a.status === "IN_PROGRESS").length;
      const resolved = store.sosAlerts.filter((a) => a.status === "RESOLVED").length;
      const cancelled = store.sosAlerts.filter((a) => a.status === "CANCELLED").length;
      const available = store.teams.filter((t) => t.status.toUpperCase() === "AVAILABLE").length;
      const deployed = store.teams.filter((t) => t.status.toUpperCase() === "DEPLOYED").length;
      const activeNodes = store.nodes.filter((n) => n.status.toUpperCase() === "ONLINE").length;

      const recentIncidents = [...store.incidents]
        .filter((i) => i.status.toUpperCase() !== "RESOLVED" && i.status.toUpperCase() !== "ARCHIVED")
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id)
        .slice(0, 8)
        .map((i) => incidentDto(i, true));

      const recentSosAlerts = [...store.sosAlerts]
        .filter((a) => !isClosedSosStatus(a.status))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id)
        .slice(0, 10)
        .map(sosDto);

      const recentActivity = [...store.activityLogs]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id)
        .slice(0, 8);

      res.json({
        activeIncidents,
        activeSos,
        pendingRequests: received,
        completedRescues: resolved,
        availableRescuers: available,
        resolvedIncidents,
        teamsDeployed: deployed,
        teamsAvailable: available,
        activeNodes,
        totalNodes: store.nodes.length,
        connectedMeshClients: hub.connectedCount(),
        citizens: store.accounts.filter((u) => u.role === "CITIZEN").length,
        responders: store.accounts.filter((u) => u.role === "RESPONDER" || u.role === "ADMIN").length,
        received,
        assigned,
        enRoute,
        inProgress,
        resolved,
        cancelled,
        recentIncidents,
        recentSosAlerts,
        recentActivity,
      });
    })
  );

  router.get(
    "/map",
    handle((req, res) => {
      const user = requireUser(req);
      const store = getStore();
      if (user.role === "ADMIN") {
        res.json({
          sosAlerts: [...store.sosAlerts]
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
            .map(sosDto),
          incidents: [...store.incidents]
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
            .map((i) => incidentDto(i, true)),
          teams: [...store.teams].sort((a, b) => a.name.localeCompare(b.name)).map(teamDto),
          nodes: [...store.nodes].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(nodeDto),
        });
        return;
      }

      let visibleAlerts: SosAlert[] = [];
      let visibleTeams: RescueTeam[] = [];
      if (user.role === "RESPONDER") {
        if (user.rescueTeamId != null) {
          const alertIds = new Set(
            store.assignments
              .filter((a) => a.teamId === user.rescueTeamId && !isClosedSosStatus(a.status))
              .map((a) => a.sosAlertId)
          );
          visibleAlerts = store.sosAlerts.filter((s) => alertIds.has(s.id) && !isClosedSosStatus(s.status));
          const team = store.teams.find((t) => t.id === user.rescueTeamId);
          if (team) visibleTeams = [team];
        }
      } else {
        visibleAlerts = store.sosAlerts.filter(
          (s) => s.reporterId === user.id && !isClosedSosStatus(s.status)
        );
      }

      res.json({
        sosAlerts: visibleAlerts.map(sosDto),
        incidents: [...store.incidents]
          .filter((i) => i.status.toUpperCase() !== "ARCHIVED")
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map((i) => incidentDto(i, false)),
        teams: visibleTeams.map(teamDto),
        nodes: [],
      });
    })
  );

  /* -------------------- ADMIN -------------------- */
  function parseRoleParam(value: unknown, required: boolean): UserRole | null {
    const clean = str(value).trim().toUpperCase();
    if (!clean) {
      if (required) throw new ApiError(400, "Role is required.");
      return null;
    }
    if (clean === "CITIZEN" || clean === "RESPONDER" || clean === "ADMIN") {
      return clean;
    }
    throw new ApiError(400, "Role must be CITIZEN, RESPONDER or ADMIN.");
  }

  function requireNoOpenAssignments(teamId: number | null): void {
    if (teamId == null) return;
    const open = getStore().assignments.some(
      (a) => a.teamId === teamId && !isClosedSosStatus(a.status)
    );
    if (open) {
      throw new ApiError(
        409,
        "This rescuer's team has an active assignment. Reassign or close it first."
      );
    }
  }

  router.get(
    "/admin/users",
    handle((req, res) => {
      requireRole(req, "ADMIN");
      const filter = parseRoleParam(req.query.role, false);
      const users = [...getStore().accounts]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id)
        .filter((u) => !filter || u.role === filter);
      res.json(users.map(adminUserDto));
    })
  );

  router.put(
    "/admin/users/:id/role",
    handle((req, res) => {
      const admin = requireRole(req, "ADMIN");
      const store = getStore();
      const id = parseId(req.params.id);
      const target = store.accounts.find((u) => u.id === id);
      if (!target) throw new ApiError(404, "User not found.");
      const newRole = parseRoleParam(req.body?.role, true)!;
      const oldRole = target.role;
      if (newRole === oldRole && newRole !== "RESPONDER") {
        res.json(adminUserDto(target));
        return;
      }
      if (target.id === admin.id && newRole !== "ADMIN") {
        throw new ApiError(409, "You cannot remove your own administrator access.");
      }
      const activeAdmins = store.accounts.filter((u) => u.role === "ADMIN" && u.enabled).length;
      if (oldRole === "ADMIN" && newRole !== "ADMIN" && activeAdmins <= 1) {
        throw new ApiError(409, "At least one active administrator is required.");
      }
      if (oldRole === "RESPONDER" && newRole !== "RESPONDER") {
        requireNoOpenAssignments(target.rescueTeamId);
        target.rescueTeamId = null;
      }

      target.role = newRole;
      target.userType = newRole === "ADMIN" ? "Admin" : newRole === "RESPONDER" ? "Responder" : "Citizen";
      if (newRole === "RESPONDER") {
        let team: RescueTeam | undefined;
        if (req.body?.teamId != null) {
          team = store.teams.find((t) => t.id === Number(req.body.teamId));
          if (!team) throw new ApiError(404, "Rescue team not found.");
        } else if (target.rescueTeamId != null) {
          team = store.teams.find((t) => t.id === target.rescueTeamId);
        }
        if (!team) {
          const base = `${fullNameOf(target)} (Individual)`;
          const exists = store.teams.some((t) => t.name.toLowerCase() === base.toLowerCase());
          team = {
            id: nextSeq(store, "team"),
            name: exists ? `${base} #${target.id}` : base,
            specialty: "Individual rescuer",
            status: "AVAILABLE",
            latitude: target.latitude,
            longitude: target.longitude,
            memberCount: 1,
          };
          store.teams.push(team);
        }
        target.rescueTeamId = team.id;
      }
      recordActivity(
        store,
        admin,
        "ROLE_CHANGED",
        "USER",
        target.id,
        `${fullNameOf(target)}: ${oldRole} -> ${newRole}`
      );
      persistStore(store);
      res.json(adminUserDto(target));
    })
  );

  router.put(
    "/admin/users/:id/team",
    handle((req, res) => {
      const admin = requireRole(req, "ADMIN");
      const store = getStore();
      const id = parseId(req.params.id);
      const target = store.accounts.find((u) => u.id === id);
      if (!target) throw new ApiError(404, "User not found.");
      if (target.role !== "RESPONDER") {
        throw new ApiError(409, "Only rescuer accounts can be linked to a rescue team.");
      }
      const teamId = req.body?.teamId == null ? null : Number(req.body.teamId);
      if (teamId === null) {
        requireNoOpenAssignments(target.rescueTeamId);
        target.rescueTeamId = null;
        recordActivity(store, admin, "TEAM_UNLINKED", "USER", target.id, `${fullNameOf(target)} unlinked from team`);
      } else {
        const team = store.teams.find((t) => t.id === teamId);
        if (!team) throw new ApiError(404, "Rescue team not found.");
        if (target.rescueTeamId != null && target.rescueTeamId !== teamId) {
          requireNoOpenAssignments(target.rescueTeamId);
        }
        target.rescueTeamId = team.id;
        recordActivity(
          store,
          admin,
          "TEAM_LINKED",
          "USER",
          target.id,
          `${fullNameOf(target)} linked to ${team.name}`
        );
      }
      persistStore(store);
      res.json(adminUserDto(target));
    })
  );

  router.put(
    "/admin/users/:id/enabled",
    handle((req, res) => {
      const admin = requireRole(req, "ADMIN");
      const store = getStore();
      const id = parseId(req.params.id);
      const target = store.accounts.find((u) => u.id === id);
      if (!target) throw new ApiError(404, "User not found.");
      if (typeof req.body?.enabled !== "boolean") {
        throw new ApiError(400, "Enabled flag is required.");
      }
      const enabled = req.body.enabled;
      if (!enabled) {
        if (target.id === admin.id) {
          throw new ApiError(409, "You cannot disable your own account.");
        }
        const activeAdmins = store.accounts.filter((u) => u.role === "ADMIN" && u.enabled).length;
        if (target.role === "ADMIN" && target.enabled && activeAdmins <= 1) {
          throw new ApiError(409, "At least one active administrator is required.");
        }
      }
      target.enabled = enabled;
      if (!enabled) deleteSessionsForUser(target.id);
      recordActivity(
        store,
        admin,
        enabled ? "USER_ENABLED" : "USER_DISABLED",
        "USER",
        target.id,
        fullNameOf(target)
      );
      persistStore(store);
      res.json(adminUserDto(target));
    })
  );

  router.get(
    "/admin/activity",
    handle((req, res) => {
      requireRole(req, "ADMIN");
      const limitRaw = Number(req.query.limit ?? 50);
      const bounded = Math.max(1, Math.min(Number.isFinite(limitRaw) ? limitRaw : 50, 100));
      const entries = [...getStore().activityLogs]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id)
        .slice(0, bounded);
      res.json(entries);
    })
  );

  router.get(
    "/admin/reports",
    handle((req, res) => {
      requireRole(req, "ADMIN");
      const store = getStore();
      const alerts = store.sosAlerts;
      const byStatus: Record<string, number> = {};
      for (const s of SOS_STATUS_ORDER) {
        byStatus[s] = alerts.filter((a) => a.status === s).length;
      }
      const byCategory: Record<string, number> = {};
      const bySeverity: Record<string, number> = {};
      let totalMinutes = 0;
      let resolvedCount = 0;
      for (const a of alerts) {
        byCategory[a.category] = (byCategory[a.category] ?? 0) + 1;
        bySeverity[a.severity] = (bySeverity[a.severity] ?? 0) + 1;
        if (a.status === "RESOLVED" && a.createdAt && a.resolvedAt) {
          totalMinutes += (Date.parse(a.resolvedAt) - Date.parse(a.createdAt)) / 60_000;
          resolvedCount++;
        }
      }
      const teams = [...store.teams]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((team) => ({
          name: team.name,
          specialty: team.specialty,
          status: team.status,
          completed: store.assignments.filter((a) => a.teamId === team.id && a.status === "RESOLVED").length,
          active: store.assignments.filter((a) => a.teamId === team.id && !isClosedSosStatus(a.status)).length,
        }));
      const usersByRole: Record<UserRole, number> = {
        CITIZEN: store.accounts.filter((u) => u.role === "CITIZEN").length,
        RESPONDER: store.accounts.filter((u) => u.role === "RESPONDER").length,
        ADMIN: store.accounts.filter((u) => u.role === "ADMIN").length,
      };
      res.json({
        totalRequests: alerts.length,
        byStatus,
        byCategory,
        bySeverity,
        averageResolutionMinutes: resolvedCount === 0 ? null : totalMinutes / resolvedCount,
        teams,
        usersByRole,
      });
    })
  );

  return router;
}
