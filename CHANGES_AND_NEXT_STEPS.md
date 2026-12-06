# Role-based access control update: changes and next steps

## How to build, test and run (Windows Command Prompt / PowerShell)

```bat
cd Community-MeshNetwork-main
mvn clean test
```
Run this first. The Java code was type-checked against stand-ins for Spring, but it could **not** be compiled or run with the real Spring/Maven in the environment where it was written, so this is the first real test. If anything fails, send me the first error message.

```bat
REM start with demo accounts
set MESH_SEED_DEMO_DATA=true
mvn spring-boot:run
```
PowerShell: `$env:MESH_SEED_DEMO_DATA = "true"` then `mvn spring-boot:run`. Open http://localhost:18082.

If you already have a database in `data\` from the old version and it behaves oddly, stop the app and delete `data\mesh2db-18082.mv.db`, then start again with seeding on (this removes all local data).

With the app running, in a second PowerShell window: `.\scripts\smoke-test.ps1`

## Changed backend files
- `auth/AccessPolicy.java` (new), `auth/AuthInterceptor.java`, `auth/AuthService.java`: central route rules, all `/api/**` needs login except login/signup, disabled accounts are rejected, stale token no longer blocks login.
- `common/RequestContext.java`: `requireRole()` used inside services as a second layer.
- `account/UserAccount.java`, `account/AccountService.java`: rescue team link + enabled flag; disabled accounts cannot log in.
- `sos/*`: new `EN_ROUTE` status, status timeline (`SosStatusEvent`, `SosTimelineService`), requester-safe tracking view, cancel own request, admin-only list/detail/status.
- `rescue/*`: admin-only teams/assignments, reassign, override rules, rescuer endpoints scoped to own team (`RescuerController`), availability and location.
- `admin/*` (new): users, roles, team linking, enable/disable, reports, activity log.
- `audit/*` (new): activity log entity/service.
- `incident/*`: create/update/archive admin only; non-admins get a public view without internal counters.
- `node/NodeService.java`: node list admin only; heartbeat only by owner or admin.
- `dashboard/DashboardService.java`: stats admin only; map data scoped per role.
- `mesh/MeshService.java`, `config/WebSocketConfig.java`: chat and WebSocket need a valid login.
- `config/DataSeeder.java`: second rescuer and citizen, rescuers linked to teams. `config/SchemaUpgradeRunner.java` (new): lets old databases store the new status.
- Tests: `Mesh2ApplicationTests` updated to the new rules; `RoleAccessTests` (new).

## Changed frontend files (`src/main/resources/static`)
- `js/script.js`: role/status labels, page guard, per-role menu with mobile hamburger, tracking timeline, rescuer dashboard, admin operations/users/reports.
- `css/style.css`: additions only (nav toggle, timeline, tables, dialogs, badges).
- New pages: `user-dashboard.html`, `rescuer-dashboard.html`, `admin-dashboard.html`, `admin-users.html`, `admin-reports.html`.
- `dashboard.html` now only redirects to the role's dashboard. `response.html` is the admin Rescue Operations page. Updated: `index`, `login` (demo credentials removed, role-aware redirect), `signup`, `sos`, `incidents`, `mesh`, `network-map`, `profile`.
- `scripts/smoke-test.ps1` and `README.md` updated.

## Behaviour changes to be aware of
- Responders can no longer create incidents, assign teams or see all requests (admin only).
- The old `/api/sos/{id}/status` and `/advance` endpoints are admin only and refuse to move a request forward without a team.
- Anonymous reading of dashboard, map, SOS, nodes and mesh chat is gone.

## Still to do / known limits
1. Run `mvn clean test` and the smoke test (not possible where this was built). Fix anything they report.
2. Click through each role in a real browser on a phone-sized window. The page logic was tested with a simulated browser, but real layout/visual checks were not possible.
3. Add HTTPS, login rate limiting and move the WebSocket token out of the URL before any real-world deployment.
4. Not built (no support in the project): system settings page, email/SMS notifications, sharing a rescuer's phone number with the requester, rescuers declining an assignment, live push (pages refresh by polling every 10-15 seconds).
5. Static HTML files are public by nature (browsers cannot send the token header when loading a page); the data behind them is protected by the API.

## Added after the first handover
- `auth/LoginAttemptLimiter.java` (new) and `account/AccountService.java`: login rate limiting (5 failures per email, 15 minute lock, HTTP 429). `LoginAttemptLimiterTests` added.
- `.run/*.run.xml`: IntelliJ run configurations (app with demo data, app without, `mvn clean test`). README has an IntelliJ section.
- Still not done (need design decisions or a real build/browser to verify): HTTPS, moving the WebSocket token out of the URL, system settings page, notifications, rescuer phone sharing, rescuers declining an assignment, live push.
