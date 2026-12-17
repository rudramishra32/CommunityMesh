import fs from "node:fs";
import path from "node:path";
import bcrypt from "bcryptjs";
import {
  ActivityLog,
  AuthSession,
  Incident,
  MeshMessage,
  NetworkNode,
  RescueAssignment,
  RescueTeam,
  SosAlert,
  SosStatus,
  SosStatusEvent,
  UserAccount,
  UserRole,
} from "./types.js";

export interface StoreState {
  accounts: UserAccount[];
  sessions: Map<string, AuthSession>;
  incidents: Incident[];
  teams: RescueTeam[];
  sosAlerts: SosAlert[];
  sosStatusEvents: SosStatusEvent[];
  assignments: RescueAssignment[];
  nodes: NetworkNode[];
  meshMessages: MeshMessage[];
  activityLogs: ActivityLog[];
  nextId: Record<string, number>;
  initialized: boolean;
}

const g = globalThis as unknown as { __communityMeshStore?: StoreState };

function snapshotFilePath(): string {
  if (process.env.VERCEL === "1" || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    return "/tmp/community-mesh-store.json";
  }
  return path.join(process.cwd(), ".data", "community-mesh-store.json");
}

function createEmptyStore(): StoreState {
  return {
    accounts: [],
    sessions: new Map(),
    incidents: [],
    teams: [],
    sosAlerts: [],
    sosStatusEvents: [],
    assignments: [],
    nodes: [],
    meshMessages: [],
    activityLogs: [],
    nextId: {
      account: 1,
      incident: 1,
      team: 1,
      sos: 1,
      event: 1,
      assignment: 1,
      node: 1,
      message: 1,
      log: 1,
    },
    initialized: false,
  };
}

export function persistStore(store: StoreState = getStore()): void {
  try {
    const file = snapshotFilePath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const serializable = {
      accounts: store.accounts,
      incidents: store.incidents,
      teams: store.teams,
      sosAlerts: store.sosAlerts,
      sosStatusEvents: store.sosStatusEvents,
      assignments: store.assignments,
      nodes: store.nodes,
      meshMessages: store.meshMessages.slice(-200),
      activityLogs: store.activityLogs.slice(-200),
      nextId: store.nextId,
    };
    fs.writeFileSync(file, JSON.stringify(serializable), "utf8");
  } catch {
    // Best-effort snapshot persistence; safe no-op on read-only environments.
  }
}

function tryLoadSnapshot(store: StoreState): boolean {
  try {
    const file = snapshotFilePath();
    if (!fs.existsSync(file)) return false;
    const raw = fs.readFileSync(file, "utf8");
    const parsed = JSON.parse(raw) as Partial<StoreState>;
    if (!Array.isArray(parsed.accounts) || parsed.accounts.length === 0) {
      return false;
    }
    store.accounts = parsed.accounts;
    store.incidents = Array.isArray(parsed.incidents) ? parsed.incidents : [];
    store.teams = Array.isArray(parsed.teams) ? parsed.teams : [];
    store.sosAlerts = Array.isArray(parsed.sosAlerts) ? parsed.sosAlerts : [];
    store.sosStatusEvents = Array.isArray(parsed.sosStatusEvents) ? parsed.sosStatusEvents : [];
    store.assignments = Array.isArray(parsed.assignments) ? parsed.assignments : [];
    store.nodes = Array.isArray(parsed.nodes) ? parsed.nodes : [];
    store.meshMessages = Array.isArray(parsed.meshMessages) ? parsed.meshMessages : [];
    store.activityLogs = Array.isArray(parsed.activityLogs) ? parsed.activityLogs : [];
    if (parsed.nextId && typeof parsed.nextId === "object") {
      store.nextId = { ...store.nextId, ...parsed.nextId };
    }
    return true;
  } catch {
    return false;
  }
}

export function getStore(): StoreState {
  if (!g.__communityMeshStore) {
    g.__communityMeshStore = createEmptyStore();
  }
  const store = g.__communityMeshStore;
  if (!store.initialized) {
    store.initialized = true;
    const loaded = tryLoadSnapshot(store);
    if (!loaded) {
      seedStore(store);
    } else {
      ensurePermanentAccounts(store);
    }
  }
  return store;
}

export function nextSeq(store: StoreState, key: string): number {
  const current = store.nextId[key] ?? 1;
  store.nextId[key] = current + 1;
  return current;
}

export function recordActivity(
  store: StoreState,
  actor: UserAccount | null,
  action: string,
  targetType: string,
  targetId: number | null,
  details: string | null
): void {
  const trimmed =
    details == null ? null : details.length > 500 ? details.slice(0, 500) : details;
  store.activityLogs.push({
    id: nextSeq(store, "log"),
    actorUserId: actor ? actor.id : null,
    actorName: actor ? `${actor.firstName} ${actor.lastName}`.trim() : "System",
    actorRole: actor ? actor.role : "SYSTEM",
    action,
    targetType,
    targetId,
    details: trimmed,
    createdAt: new Date().toISOString(),
  });
}

export function recordTimelineEvent(
  store: StoreState,
  sosAlertId: number,
  status: SosStatus,
  note: string | null,
  actorRole: string,
  createdAt?: string
): void {
  const cleaned = note && note.trim() ? note.trim().slice(0, 500) : null;
  store.sosStatusEvents.push({
    id: nextSeq(store, "event"),
    sosAlertId,
    status,
    note: cleaned,
    actorRole,
    createdAt: createdAt ?? new Date().toISOString(),
  });
}

function ensurePermanentAccounts(store: StoreState): void {
  const nowIso = new Date().toISOString();
  const adminEmail = (process.env.MESH_ADMIN_EMAIL || "admin@mesh.local").trim().toLowerCase();
  const adminPass = (process.env.MESH_ADMIN_PASSWORD || "Admin@Mesh2026").trim();
  const existingAdmin = store.accounts.find((u) => u.email === adminEmail);
  if (!existingAdmin) {
    store.accounts.push({
      id: nextSeq(store, "account"),
      firstName: (process.env.MESH_ADMIN_FIRST_NAME || "Asha").trim(),
      lastName: (process.env.MESH_ADMIN_LAST_NAME || "Coordinator").trim(),
      email: adminEmail,
      phone: (process.env.MESH_ADMIN_PHONE || "9000000001").trim(),
      userType: "Admin",
      role: "ADMIN",
      enabled: true,
      rescueTeamId: null,
      passwordHash: bcrypt.hashSync(adminPass, 10),
      emergencyContactName: null,
      emergencyContactPhone: null,
      latitude: 28.6139,
      longitude: 77.209,
      lastSeenAt: null,
      createdAt: nowIso,
    });
  }

  const permanentUserEmail = "user@mesh.local";
  if (!store.accounts.some((u) => u.email === permanentUserEmail)) {
    store.accounts.push({
      id: nextSeq(store, "account"),
      firstName: "Community",
      lastName: "Visitor",
      email: permanentUserEmail,
      phone: "9000000000",
      userType: "Citizen",
      role: "CITIZEN",
      enabled: true,
      rescueTeamId: null,
      passwordHash: bcrypt.hashSync("User@Mesh2026", 10),
      emergencyContactName: "Community Helpdesk",
      emergencyContactPhone: "9000000001",
      latitude: 28.6139,
      longitude: 77.209,
      lastSeenAt: null,
      createdAt: nowIso,
    });
  }
}

function seedStore(store: StoreState): void {
  const shouldSeed = process.env.MESH_SEED_DEMO_DATA !== "false";
  if (shouldSeed && store.accounts.length === 0) {
    const now = Date.now();
    const iso = (offsetMinutes: number) => new Date(now + offsetMinutes * 60_000).toISOString();
    const demoPasswordHash = bcrypt.hashSync("password123", 10);
    const permanentAdminPass = (process.env.MESH_ADMIN_PASSWORD || "Admin@Mesh2026").trim();
    const permanentAdminEmail = (process.env.MESH_ADMIN_EMAIL || "admin@mesh.local").trim().toLowerCase();
    const permanentAdminHash = bcrypt.hashSync(permanentAdminPass, 10);
    const permanentUserHash = bcrypt.hashSync("User@Mesh2026", 10);

    const buildUser = (
      firstName: string,
      lastName: string,
      email: string,
      phone: string,
      userType: string,
      role: UserRole,
      lat: number,
      lng: number,
      passwordHash: string = demoPasswordHash
    ): UserAccount => {
      const user: UserAccount = {
        id: nextSeq(store, "account"),
        firstName,
        lastName,
        email,
        phone,
        userType,
        role,
        enabled: true,
        rescueTeamId: null,
        passwordHash,
        emergencyContactName: null,
        emergencyContactPhone: null,
        latitude: lat,
        longitude: lng,
        lastSeenAt: null,
        createdAt: iso(-180),
      };
      store.accounts.push(user);
      return user;
    };

    const admin = buildUser("Asha", "Coordinator", permanentAdminEmail, "9000000001", "Admin", "ADMIN", 28.6139, 77.209, permanentAdminHash);
    const permanentUser = buildUser("Community", "Visitor", "user@mesh.local", "9000000000", "Citizen", "CITIZEN", 28.6139, 77.209, permanentUserHash);
    permanentUser.emergencyContactName = "Community Helpdesk";
    permanentUser.emergencyContactPhone = "9000000001";

    const responder = buildUser("Ravi", "Responder", "responder@mesh.local", "9000000002", "Responder", "RESPONDER", 28.62, 77.21);
    const responderTwo = buildUser("Maya", "Responder", "responder2@mesh.local", "9000000004", "Responder", "RESPONDER", 28.619, 77.218);
    const citizen = buildUser("Neha", "Citizen", "citizen@mesh.local", "9000000003", "Citizen", "CITIZEN", 28.612, 77.22);
    buildUser("Karan", "Citizen", "citizen2@mesh.local", "9000000005", "Citizen", "CITIZEN", 28.61, 77.221);
    citizen.emergencyContactName = "Anil Citizen";
    citizen.emergencyContactPhone = "9000000099";

    const addIncident = (
      title: string,
      type: string,
      sector: string,
      description: string,
      severity: string,
      latitude: number,
      longitude: number,
      activeSosCount: number,
      responseTeamCount: number
    ): Incident => {
      const incident: Incident = {
        id: nextSeq(store, "incident"),
        title,
        type,
        sector,
        description,
        severity,
        status: "ACTIVE",
        latitude,
        longitude,
        activeSosCount,
        responseTeamCount,
        createdAt: iso(-120),
        updatedAt: iso(-60),
      };
      store.incidents.push(incident);
      return incident;
    };

    const flood = addIncident("Flood — Sector A", "FLOOD", "Sector A — Riverside", "Water levels rising rapidly near the riverside.", "CRITICAL", 28.6145, 77.2085, 1, 1);
    const quake = addIncident("Earthquake — Sector B", "EARTHQUAKE", "Sector B — Central", "Building damage reported in central blocks.", "CRITICAL", 28.618, 77.215, 1, 1);
    const fire = addIncident("Fire — Sector C", "FIRE", "Sector C — Industrial", "Warehouse fire spreading toward storage units.", "HIGH", 28.61, 77.225, 1, 0);
    const rain = addIncident("Heavy Rain — Sector D", "CYCLONE", "Sector D — Coastal", "Strong winds and rainfall under monitoring.", "MEDIUM", 28.605, 77.23, 0, 1);

    const addTeam = (
      name: string,
      specialty: string,
      latitude: number,
      longitude: number,
      memberCount: number,
      status: string
    ): RescueTeam => {
      const team: RescueTeam = {
        id: nextSeq(store, "team"),
        name,
        specialty,
        status,
        latitude,
        longitude,
        memberCount,
      };
      store.teams.push(team);
      return team;
    };

    const alpha = addTeam("Rescue Team Alpha", "Search & Rescue", 28.616, 77.212, 6, "DEPLOYED");
    const medical = addTeam("Medical Team 02", "Medical", 28.619, 77.218, 4, "DEPLOYED");
    addTeam("Fire Response Unit", "Firefighting", 28.611, 77.222, 5, "AVAILABLE");
    const evacuate = addTeam("Evacuation Team", "Evacuation", 28.607, 77.228, 8, "AVAILABLE");

    responder.rescueTeamId = alpha.id;
    responderTwo.rescueTeamId = medical.id;

    const addSos = (
      publicCode: string,
      reporter: UserAccount,
      category: string,
      description: string,
      latitude: number,
      longitude: number,
      locationLabel: string,
      severity: string,
      incidentId: number,
      team: RescueTeam | null,
      status: SosStatus,
      createdOffset: number,
      updatedOffset: number,
      resolvedOffset: number | null
    ): SosAlert => {
      const alert: SosAlert = {
        id: nextSeq(store, "sos"),
        publicCode,
        reporterId: reporter.id,
        reporterName: `${reporter.firstName} ${reporter.lastName}`.trim(),
        category,
        description,
        latitude,
        longitude,
        locationLabel,
        status,
        severity,
        incidentId,
        assignedTeamId: team ? team.id : null,
        assignedTeamName: team ? team.name : null,
        createdAt: iso(createdOffset),
        updatedAt: iso(updatedOffset),
        resolvedAt: resolvedOffset == null ? null : iso(resolvedOffset),
      };
      store.sosAlerts.push(alert);
      return alert;
    };

    const trapped = addSos("CM-1042", citizen, "Trapped", "Person trapped under debris near Sector B market.", 28.6175, 77.214, "Sector B Market", "CRITICAL", quake.id, alpha, "IN_PROGRESS", -55, -15, null);
    const medicalSos = addSos("CM-1041", citizen, "Medical", "Urgent medical help needed in Sector A shelter.", 28.613, 77.2095, "Sector A Shelter", "HIGH", flood.id, medical, "ASSIGNED", -40, -25, null);
    const evacuateSos = addSos("CM-1038", citizen, "Evacuation", "Family requesting evacuation assistance.", 28.6065, 77.229, "Sector D Coast Road", "MEDIUM", rain.id, evacuate, "RESOLVED", -95, -50, -50);
    const fireSos = addSos("CM-1043", admin, "Fire", "Smoke reported near industrial storage.", 28.6105, 77.2245, "Sector C Warehouse", "HIGH", fire.id, null, "RECEIVED", -10, -10, null);

    recordTimelineEvent(store, trapped.id, "RECEIVED", null, "CITIZEN", trapped.createdAt);
    recordTimelineEvent(store, trapped.id, "ASSIGNED", null, "ADMIN", iso(-45));
    recordTimelineEvent(store, trapped.id, "EN_ROUTE", "Team dispatched from base.", "RESPONDER", iso(-30));
    recordTimelineEvent(store, trapped.id, "IN_PROGRESS", "On scene clearing debris.", "RESPONDER", trapped.updatedAt);

    recordTimelineEvent(store, medicalSos.id, "RECEIVED", null, "CITIZEN", medicalSos.createdAt);
    recordTimelineEvent(store, medicalSos.id, "ASSIGNED", null, "ADMIN", medicalSos.updatedAt);

    recordTimelineEvent(store, evacuateSos.id, "RECEIVED", null, "CITIZEN", evacuateSos.createdAt);
    recordTimelineEvent(store, evacuateSos.id, "ASSIGNED", null, "ADMIN", iso(-85));
    recordTimelineEvent(store, evacuateSos.id, "RESOLVED", "Family safely evacuated to shelter.", "RESPONDER", evacuateSos.updatedAt);

    recordTimelineEvent(store, fireSos.id, "RECEIVED", null, "ADMIN", fireSos.createdAt);

    store.assignments.push(
      {
        id: nextSeq(store, "assignment"),
        sosAlertId: trapped.id,
        sosPublicCode: trapped.publicCode,
        teamId: alpha.id,
        teamName: alpha.name,
        category: trapped.category,
        notes: "Primary search unit",
        status: "IN_PROGRESS",
        createdAt: iso(-45),
        updatedAt: iso(-15),
      },
      {
        id: nextSeq(store, "assignment"),
        sosAlertId: medicalSos.id,
        sosPublicCode: medicalSos.publicCode,
        teamId: medical.id,
        teamName: medical.name,
        category: medicalSos.category,
        notes: "Stabilize and transport",
        status: "ASSIGNED",
        createdAt: iso(-25),
        updatedAt: iso(-25),
      },
      {
        id: nextSeq(store, "assignment"),
        sosAlertId: evacuateSos.id,
        sosPublicCode: evacuateSos.publicCode,
        teamId: evacuate.id,
        teamName: evacuate.name,
        category: evacuateSos.category,
        notes: "Completed coastal evacuation",
        status: "RESOLVED",
        createdAt: iso(-85),
        updatedAt: iso(-50),
      }
    );

    const addNode = (
      nodeCode: string,
      displayName: string,
      nodeType: string,
      ownerUserId: number | null,
      latitude: number,
      longitude: number
    ) => {
      store.nodes.push({
        id: nextSeq(store, "node"),
        nodeCode,
        displayName,
        nodeType,
        ownerUserId,
        latitude,
        longitude,
        status: "ONLINE",
        lastSeenAt: iso(-2),
        createdAt: iso(-150),
      });
    };

    addNode("NODE-GATEWAY", "Community Gateway", "GATEWAY", admin.id, 28.6139, 77.209);
    addNode("NODE-ALPHA", "Responder Node Alpha", "RESPONDER", responder.id, 28.616, 77.212);
    addNode("NODE-SHELTER", "Sector A Shelter Node", "RELAY", citizen.id, 28.613, 77.2095);
    addNode("NODE-COAST", "Coastal Relay", "RELAY", null, 28.606, 77.2295);

    store.meshMessages.push(
      {
        id: nextSeq(store, "message"),
        senderId: citizen.id,
        senderName: `${citizen.firstName} ${citizen.lastName}`,
        content: "Water needed in Sector A.",
        deliveryStatus: "DELIVERED",
        hopCount: 2,
        createdAt: iso(-20),
      },
      {
        id: nextSeq(store, "message"),
        senderId: responder.id,
        senderName: `${responder.firstName} ${responder.lastName}`,
        content: "Emergency team notified.",
        deliveryStatus: "DELIVERED",
        hopCount: 1,
        createdAt: iso(-12),
      },
      {
        id: nextSeq(store, "message"),
        senderId: admin.id,
        senderName: `${admin.firstName} ${admin.lastName}`,
        content: "Keep shelter gate open for arrivals.",
        deliveryStatus: "DELIVERED",
        hopCount: 3,
        createdAt: iso(-5),
      }
    );

    recordActivity(store, admin, "ASSIGNED", "SOS", medicalSos.id, `${medicalSos.publicCode} assigned to ${medical.name}`);
  } else {
    ensurePermanentAccounts(store);
  }
  persistStore(store);
}
