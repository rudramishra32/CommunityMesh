# Project Case Study: Community Mesh
### Local Wi-Fi & Web-Resilient Disaster Management and Rescue Coordination System

---

## 1. Executive Summary
During natural disasters such as floods, earthquakes, cyclones, and urban fires, fragmented communication delays rescue dispatch and prevents situational awareness. **Community Mesh** solves this coordination gap by providing a unified, lightweight web platform that connects **citizens in distress**, **field rescue teams**, and **emergency command administrators** through structured SOS intake, live dispatch pipelines, multi-incident tracking, network node monitoring, and real-time mesh messaging.

---

## 2. System Objectives & Architecture
- **Fast Citizen Emergency Intake:** Citizens submit categorized SOS alerts (`Medical`, `Trapped`, `Evacuation`, `Missing Person`) with severity classification, landmarks, notes, and optional GPS coordinates.
- **Strict Role Separation (RBAC):** Separate portals prevent unauthorized access to system-wide telemetry while giving citizens clear visibility into their own request timeline.
- **End-to-End Rescue Lifecycle:** Every SOS request progresses transparently through `Submitted → Assigned → Rescuer En Route → Rescue in Progress → Completed`.
- **Dual Deployment Ready:** Runs identically on a local Node.js Express + WebSocket server (`port 3000`) and on **Vercel Serverless Functions** (`vercel.json` + `api/index.ts`) using stateless HMAC-SHA256 session tokens and signed SOS receipt synchronization.

---

## 3. Permanent Demonstration & Access Credentials

Use the following permanent credentials when evaluating, presenting, or deploying the live Vercel website:

| Role | Entry Option | Permanent User ID / Email | Permanent Password | Primary Capabilities |
|---|---|---|---|---|
| **Administrator** | **Account → Admin Login** (`login.html?mode=admin`) | `admin@mesh.local` | `Admin@Mesh2026` | Full operational overview (`admin-dashboard.html`), view all SOS requests, assign/reassign rescue teams (`response.html`), manage incidents, users & activity logs |
| **Public Visitor / Citizen** | **Account → User Login** (`login.html?mode=user`) | `user@mesh.local` | `User@Mesh2026` | Instant visitor access on Vercel, submit SOS alerts (`sos.html`), track live status on **My Dashboard** (`user-dashboard.html`), use Mesh Chat & Network Map |
| **Field Rescuer** | **Account → User Login** (`login.html?mode=user`) | `responder@mesh.local` | `password123` | Access assigned missions (`rescuer-dashboard.html`), advance rescue steps, post progress notes & update GPS availability |
| **Seeded Citizen History** | **Account → User Login** (`login.html?mode=user`) | `citizen@mesh.local` | `password123` | Demonstrates an existing citizen account with multi-stage active & resolved SOS history (`CM-1042`, `CM-1041`, `CM-1038`) |

---

## 4. End-to-End Case Study Demonstration Flow

### Step 1: Visitor / Citizen SOS Submission (`user@mesh.local`)
1. Open the website and click **Account → User Login** (or click **Fill Visitor Login** on `login.html?mode=user`).
2. Log in with `user@mesh.local` / `User@Mesh2026`.
3. Navigate to **SOS** (`sos.html`), choose an emergency category (e.g., **Medical** or **Trapped**), optionally add a landmark/description, and click the red **SOS** button.
4. Observe immediate confirmation with a unique tracking code (e.g., `CM-XXXX`) and live appearance under **My SOS History** and **My Dashboard** (`user-dashboard.html`).

### Step 2: Administrator Command Overview & Dispatch (`admin@mesh.local`)
1. Log out from the Account menu, then select **Account → Admin Login** (`login.html?mode=admin`).
2. Sign in with `admin@mesh.local` / `Admin@Mesh2026`.
3. Open **Dashboard** (`admin-dashboard.html`) to view live metrics, active incidents, recent activity logs, and the newly submitted citizen SOS request.
4. Open **Rescue Operations** (`response.html`) to assign an available rescue team (such as *Fire Response Unit* or *Evacuation Team*) to the new SOS request.

### Step 3: Rescuer Field Execution & Citizen Verification
1. Sign in as `responder@mesh.local` / `password123` (or advance directly as Admin) to move the mission from **Assigned → Rescuer En Route → Rescue in Progress → Completed**.
2. Sign back in as `user@mesh.local` and open **My Dashboard** (`user-dashboard.html`) to verify the completed live timeline and timestamps.

---

## 5. Key Engineering Improvements Verified
1. **Iframe-Safe Confirmation Modals:** Replaced all browser-native `window.confirm()` calls (which can be silently blocked in embedded/sandboxed iframes) with immediate SOS dispatch and in-page accessible `<dialog>` confirmations for destructive actions.
2. **Stateless Vercel Session & SOS Sync:** Combined HMAC-SHA256 stateless auth tokens with signed SOS sync receipts (`/api/sos/rehydrate`) and snapshot persistence so login sessions and newly submitted SOS alerts persist seamlessly across serverless requests.
3. **Separate Admin & User Login Workflows:** Added explicit **User Login** and **Admin Login** links in the Account dropdown and a dedicated mode switcher on `login.html` with strict role verification on Admin login.
