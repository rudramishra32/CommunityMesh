# Community Mesh Network

> A local Wi-Fi emergency-response platform for coordinating SOS requests, rescue teams, incidents, and community communication when mobile networks are unreliable.

Community Mesh Network helps a community coordinate during a local emergency from devices connected to the same Wi-Fi network or mobile hotspot. Citizens can raise SOS requests, rescuers can manage assigned work, and administrators can coordinate the response from one secure dashboard.

## Why it matters

During a disruption, people need a simple local system to report emergencies and organise help. This project keeps the workflow on a local network:

- **Citizens** can sign up, send SOS alerts, and follow their request status.
- **Rescuers** see their team's assignments, share updates, and advance rescue progress.
- **Administrators** manage incidents, users, rescue teams, assignments, reports, and network nodes.
- **Everyone on the local network** can use the real-time community messaging feature.

> [!IMPORTANT]
> This is a LAN / same-Wi-Fi application with a central Spring Boot server. It is not a phone-to-phone, multi-hop radio mesh, and it does not contact real emergency services.

## Features

- Secure signup and login with encrypted passwords and session tokens
- Role-based access control for Citizen, Responder, and Administrator accounts
- SOS requests with category, severity, description, location, and live timeline
- Rescue-team assignment, reassignment, status tracking, and responder updates
- Incident management with archive support
- Community mesh chat over WebSocket
- Live dashboard statistics, reports, activity log, and network map
- User profiles and emergency contacts
- Local-network access from phones and laptops

## Quick start

### Requirements

- Java 17 or later (Java 26 is supported locally)
- Maven 3.9 or later

### Run the application

```powershell
mvn spring-boot:run
```

Open the application on the server laptop:

```text
http://localhost:18082/
```

To stop the application, press `Ctrl+C` in the terminal that started it.

## First administrator

The application starts with an empty database unless demo data is explicitly enabled.

To create the first administrator in a new local H2 database, first stop every running instance of the application, then run:

```powershell
.\scripts\provision-admin.ps1
```

The script creates `admin@communitymesh.local`, generates a one-time password, and prints it once. Save that password before closing the terminal. The embedded H2 database permits only one process at a time; provisioning will fail if the web application is still running.

For this current local database, the manually provisioned administrator is:

```text
Email:    admin@mesh.com
Password: Admin@123456
```

> [!WARNING]
> The listed account is for this local development database only. Change its password or remove this documentation before sharing the project or deploying it anywhere outside a private demo environment.

## Demo data

Demo accounts and sample records are optional. To create them in a new, empty database:

```powershell
$env:MESH_SEED_DEMO_DATA = "true"
mvn spring-boot:run
```

| Role | Email | Password |
|---|---|---|
| Administrator | `admin@mesh.local` | `password123` |
| Responder | `responder@mesh.local` | `password123` |
| Responder | `responder2@mesh.local` | `password123` |
| Citizen | `citizen@mesh.local` | `password123` |
| Citizen | `citizen2@mesh.local` | `password123` |

Demo data is inserted only when the database has no users. Turning off `MESH_SEED_DEMO_DATA` does not remove existing records.

## Use it from a phone

1. Start the application on the laptop.
2. Connect the laptop and phone to the same Wi-Fi network or hotspot.
3. On Windows, run `ipconfig` and find the laptop's active Wi-Fi IPv4 address.
4. On the phone, open `http://<LAPTOP-IP>:18082/mesh.html`.

For the current local hotspot setup, the laptop address is `10.69.26.62`, so the phone URL is:

```text
http://10.69.26.62:18082/mesh.html
```

`localhost` will not work on the phone: it refers to the phone itself, not the laptop.

If Windows labels the Wi-Fi connection as **Public**, open PowerShell as Administrator and allow the application port for the hotspot subnet:

```powershell
New-NetFirewallRule -DisplayName "Community Mesh LAN (TCP 18082)" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 18082 -RemoteAddress 10.69.26.0/24 -Profile Public
```

If the phone still cannot connect, the hotspot may isolate connected devices. Disable device isolation if available, or use a standard router Wi-Fi network.

## Roles and permissions

| Capability | Citizen | Responder | Administrator |
|---|:---:|:---:|:---:|
| Sign up, log in, and edit own profile | Yes | Yes | Yes |
| Create SOS requests | Yes | Yes | Yes |
| View own SOS requests and timeline | Yes | — | — |
| View assigned team work | — | Own team | All teams |
| Update rescue status | — | Next step only | Override allowed |
| Manage users and rescue teams | — | — | Yes |
| Manage incidents, nodes, reports, and activity log | — | — | Yes |

The rescue workflow is:

```text
Submitted → Assigned → En Route → In Progress → Completed
                              └──────────────→ Cancelled
```

## Verify the project

Run the automated test suite:

```powershell
mvn test
```

The test suite includes application startup, login limiting, access control, SOS visibility, rescue workflow, and administrator authorisation checks.

For an HTTP-level demo smoke test, start the application with demo data enabled and then run:

```powershell
.\scripts\smoke-test.ps1
```

The smoke test expects the demo accounts listed above and creates test SOS, incident, message, assignment, and node records.

For a manual end-to-end check:

1. Create or sign in to a Citizen account and send an SOS request.
2. Sign in as an Administrator and assign an available rescue team.
3. Sign in as the assigned Responder and advance the request status.
4. Return to the Citizen dashboard and confirm that the timeline updates.
5. Open Mesh Communication on another device connected to the same Wi-Fi network and send a message.

## API overview

Protected write requests require this header:

```text
X-Auth-Token: <token returned by login or signup>
```

| Area | Main endpoints |
|---|---|
| Accounts | `POST /api/accounts/signup`, `POST /api/accounts/login`, `GET|PUT /api/accounts/me` |
| SOS | `POST|GET /api/sos`, `GET /api/sos/mine`, `GET /api/sos/active` |
| Incidents | `POST|GET /api/incidents`, `GET|PUT|DELETE /api/incidents/{id}` |
| Messaging | `GET|POST /api/mesh/messages`, `WS /ws/mesh` |
| Rescue | `GET|POST /api/rescue/teams`, `POST /api/rescue/assign` |
| Administration | `GET /api/dashboard`, `GET /api/admin/users`, `GET /api/admin/reports` |
| Nodes | `GET|POST /api/nodes`, `POST /api/nodes/{id}/heartbeat` |

## Project structure

```text
src/main/java/org/example/mesh2/
  account/       Accounts, authentication, and profile data
  auth/          Session tokens, access policy, and request interceptor
  sos/           SOS alerts and status timeline
  incident/      Incident management
  rescue/        Rescue teams and assignments
  mesh/          Messaging and WebSocket support
  node/          Network-node management
  dashboard/     Statistics and map payloads
  config/        Application, data seeding, and admin bootstrap configuration

src/main/resources/static/
  HTML pages, styles, JavaScript, and static documentation
```

## Technical notes and limitations

- The H2 console is disabled by default. For local troubleshooting only, set `MESH_H2_CONSOLE_ENABLED=true` before starting the app, then open `http://localhost:18082/h2-console`.
- The local H2 database uses `sa` with a blank password. Never expose the H2 console on a LAN or in production.
- Map tiles are loaded from Leaflet/OpenStreetMap services, so map imagery needs internet access even when the application server is local.
- Sessions are stored in browser `localStorage`, and WebSocket authentication uses a URL query parameter. Use HTTPS and add rate limiting before any real deployment.
- Existing database records are preserved when demo-data seeding is disabled.

## IntelliJ IDEA

1. Open the folder containing `pom.xml`.
2. Trust the project and allow Maven to finish importing.
3. Select JDK 17 or later in **File → Project Structure → Project**.
4. Run `Mesh2Application (demo data)` for demo accounts, or `Mesh2Application (no demo data)` for an empty database.

---

Built as a local, college-ready emergency-response coordination project.
#   C o m m u n i t y M e s h  
 