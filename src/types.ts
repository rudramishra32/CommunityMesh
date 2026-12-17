export type UserRole = "CITIZEN" | "RESPONDER" | "ADMIN";

export type SosStatus =
  | "RECEIVED"
  | "ASSIGNED"
  | "EN_ROUTE"
  | "IN_PROGRESS"
  | "RESOLVED"
  | "CANCELLED";

export const SOS_STATUS_ORDER: SosStatus[] = [
  "RECEIVED",
  "ASSIGNED",
  "EN_ROUTE",
  "IN_PROGRESS",
  "RESOLVED",
  "CANCELLED",
];

export function nextSosStatus(status: SosStatus): SosStatus {
  switch (status) {
    case "RECEIVED":
      return "ASSIGNED";
    case "ASSIGNED":
      return "EN_ROUTE";
    case "EN_ROUTE":
      return "IN_PROGRESS";
    case "IN_PROGRESS":
      return "RESOLVED";
    case "RESOLVED":
    case "CANCELLED":
      return status;
  }
}

export function isClosedSosStatus(status: SosStatus): boolean {
  return status === "RESOLVED" || status === "CANCELLED";
}

export function sosStage(status: SosStatus): number {
  switch (status) {
    case "RECEIVED":
      return 0;
    case "ASSIGNED":
      return 1;
    case "EN_ROUTE":
      return 2;
    case "IN_PROGRESS":
      return 3;
    case "RESOLVED":
      return 4;
    case "CANCELLED":
      return -1;
  }
}

export function sosLabel(status: SosStatus): string {
  switch (status) {
    case "RECEIVED":
      return "Submitted";
    case "ASSIGNED":
      return "Assigned";
    case "EN_ROUTE":
      return "Rescuer En Route";
    case "IN_PROGRESS":
      return "Rescue in Progress";
    case "RESOLVED":
      return "Completed";
    case "CANCELLED":
      return "Cancelled";
  }
}

export function parseSosStatus(value: unknown): SosStatus | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const normalized = value.trim().toUpperCase().replace(/[\s-]+/g, "_");
  if ((SOS_STATUS_ORDER as string[]).includes(normalized)) {
    return normalized as SosStatus;
  }
  return null;
}

export interface UserAccount {
  id: number;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  userType: string;
  role: UserRole;
  enabled: boolean;
  rescueTeamId: number | null;
  passwordHash: string;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  latitude: number | null;
  longitude: number | null;
  lastSeenAt: string | null;
  createdAt: string;
}

export interface AuthSession {
  token: string;
  userId: number;
  createdAt: number;
  expiresAt: number;
}

export interface Incident {
  id: number;
  title: string;
  type: string;
  sector: string;
  description: string | null;
  severity: string;
  status: string;
  latitude: number | null;
  longitude: number | null;
  activeSosCount: number;
  responseTeamCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface RescueTeam {
  id: number;
  name: string;
  specialty: string;
  status: string;
  latitude: number | null;
  longitude: number | null;
  memberCount: number;
}

export interface SosAlert {
  id: number;
  publicCode: string;
  reporterId: number;
  reporterName: string;
  category: string;
  description: string | null;
  latitude: number | null;
  longitude: number | null;
  locationLabel: string | null;
  status: SosStatus;
  severity: string;
  incidentId: number | null;
  assignedTeamId: number | null;
  assignedTeamName: string | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
}

export interface SosStatusEvent {
  id: number;
  sosAlertId: number;
  status: SosStatus;
  note: string | null;
  actorRole: string;
  createdAt: string;
}

export interface RescueAssignment {
  id: number;
  sosAlertId: number;
  sosPublicCode: string;
  teamId: number;
  teamName: string;
  category: string;
  notes: string | null;
  status: SosStatus;
  createdAt: string;
  updatedAt: string;
}

export interface NetworkNode {
  id: number;
  nodeCode: string;
  displayName: string;
  nodeType: string;
  ownerUserId: number | null;
  latitude: number | null;
  longitude: number | null;
  status: string;
  lastSeenAt: string;
  createdAt: string;
}

export interface MeshMessage {
  id: number;
  senderId: number;
  senderName: string;
  content: string;
  deliveryStatus: string;
  hopCount: number;
  createdAt: string;
}

export interface ActivityLog {
  id: number;
  actorUserId: number | null;
  actorName: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: number | null;
  details: string | null;
  createdAt: string;
}

export interface MeshHub {
  connectedCount(): number;
  broadcast(message: MeshMessage): void;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function fullNameOf(user: Pick<UserAccount, "firstName" | "lastName">): string {
  return `${user.firstName || ""} ${user.lastName || ""}`.trim();
}
