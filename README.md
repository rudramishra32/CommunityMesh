# 🌐 Community Mesh Network
### Disaster Response, SOS Dispatch & Local Mesh Coordination Platform

Community Mesh is a disaster-management web platform designed to help citizens, rescue responders, and command administrators coordinate emergency SOS requests, incidents, network nodes, and mesh communications when regular connectivity is disrupted.

It runs as a Node.js + TypeScript + Express application locally on port `3000` and deploys directly to **Vercel** (static frontend in `public/` + serverless Express API in `api/index.ts`).

---

## 🔑 Permanent Login Credentials (Vercel & Live Demo)

Anyone opening the deployed Vercel URL or local server can sign in using these permanent pre-provisioned credentials. Separate **User Login** and **Admin Login** options are available from the top-right **Account** menu (`login.html?mode=user` and `login.html?mode=admin`).

| Role | Login Mode | Email / User ID | Password | Access Level |
|---|---|---|---|---|
| **Administrator** | 🛡️ **Admin Login** (`login.html?mode=admin`) | `admin@mesh.local` | `Admin@Mesh2026` | Full command dashboard, live SOS triage, team dispatch, user management, incidents, nodes & reports |
| **Public Visitor / Citizen** | 👤 **User Login** (`login.html?mode=user`) | `user@mesh.local` | `User@Mesh2026` | Send emergency SOS requests, track own SOS timeline, view active sector incidents, mesh chat & map |
| **Field Rescuer** | 👤 **User Login** (`login.html?mode=user`) | `responder@mesh.local` | `password123` | View assigned rescue missions, update status (`En Route → In Progress → Resolved`), share availability & GPS |
| **Demo Citizen (Seeded)** | 👤 **User Login** (`login.html?mode=user`) | `citizen@mesh.local` | `password123` | View pre-seeded SOS history (`CM-1042`, `CM-1041`, `CM-1038`) and submit new SOS alerts |

> **Environment Overrides (Optional on Vercel):** You can customize the permanent administrator credentials via Vercel Environment Variables `MESH_ADMIN_EMAIL`, `MESH_ADMIN_PASSWORD`, and signing secret `AUTH_SECRET`.

---

## ✨ Key Features

### 🚨 Emergency SOS & Live Dashboard Sync
- One-tap emergency categorization (`Medical`, `Trapped`, `Evacuation`, `Missing Person`) with optional landmark, situation details, linked incident, and fast geolocation capture.
- Immediate submission without browser-blocked native popups, showing an instant alert code (`CM-XXXXXXXX`) and persisting requests to both **My Dashboard** (`user-dashboard.html`) and **Command Dashboard** (`admin-dashboard.html`).
- Cryptographically signed HMAC-SHA256 SOS sync receipts ensure newly submitted SOS requests remain visible across stateless Vercel serverless containers.

### 🛡️ Role-Based Access Control (RBAC)
| Capability | Visitor / Citizen | Rescuer | Administrator |
|---|:---:|:---:|:---:|
| Signup, User Login & Profile | ✅ | ✅ | ✅ |
| Send SOS Requests | ✅ | ✅ | ✅ |
| Track Own SOS Progress & Cancel | ✅ | — | — |
| View Assigned Rescue Work & Update Status | — | ✅ | ✅ |
| System-Wide Command Dashboard (`admin-dashboard.html`) | — | — | ✅ |
| Assign / Reassign Rescue Teams (`response.html`) | — | — | ✅ |
| Create / Resolve / Archive Incidents | — | — | ✅ |
| Manage Users, Roles & Audit Reports | — | — | ✅ |

**Rescue Pipeline:** `Submitted (RECEIVED) → Assigned (ASSIGNED) → Rescuer En Route (EN_ROUTE) → Rescue in Progress (IN_PROGRESS) → Completed (RESOLVED)` (or `CANCELLED`).

---

## 🏗️ Project Architecture

```text
CommunityMesh/
├── api/
│   └── index.ts          # Vercel serverless Express handler
├── src/
│   ├── app.ts            # Shared Express + middleware setup
│   ├── auth.ts           # HMAC-SHA256 stateless tokens, RBAC rules & login limiter
│   ├── routes.ts         # REST API routes (accounts, SOS, rehydrate, rescue, incidents, mesh, map, admin)
│   ├── store.ts          # Seeded data store, permanent accounts & snapshot persistence
│   └── types.ts          # Shared TypeScript interfaces & status helpers
├── public/               # Static HTML, CSS, JS & visual assets served locally and on Vercel
│   ├── index.html        # Landing page with Account dropdown (User Login / Admin Login)
│   ├── login.html        # Dual-tab User Login & Admin Login portal
│   ├── sos.html          # Emergency SOS dispatch & live personal SOS history
│   ├── user-dashboard.html
│   ├── admin-dashboard.html
│   ├── rescuer-dashboard.html
│   ├── response.html
│   ├── incidents.html
│   ├── mesh.html
│   └── network-map.html
├── docs/
│   ├── CASE_STUDY.md     # Project Case Study & Live Demonstration Guide
│   ├── PRIVACY_POLICY.md
│   └── TERMS_OF_USE.md
├── server.ts             # Local HTTP + WebSocket server (port 3000)
├── vercel.json           # Vercel build & /api rewrite config
└── package.json
```

---

## 🚀 Running Locally & Deploying on Vercel

### Local Development
```bash
npm install
npm run dev
```
Open `http://localhost:3000` in your browser.

### Typecheck & Build Verification
```bash
npm run build
npm run lint
```

### Deploy on Vercel
1. Push this repository to GitHub/GitLab/Bitbucket and import it into Vercel.
2. Vercel automatically detects `vercel.json` (`outputDirectory: public`, `/api/(.*)` routed to `api/index.ts`).
3. Set `AUTH_SECRET` in Vercel Environment Variables for production token signing (optional for demos; defaults cleanly).
4. Deploy and test immediately using `user@mesh.local` / `User@Mesh2026` (User Login) or `admin@mesh.local` / `Admin@Mesh2026` (Admin Login).
