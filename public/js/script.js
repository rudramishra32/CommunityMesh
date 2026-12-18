/* ==============================
   Community Mesh shared client
============================== */

const AUTH_TOKEN_KEY = "communityMeshAuthToken";
const CURRENT_USER_KEY = "communityMeshCurrentUser";
const USERS_CACHE_KEY = "communityMeshUsers";
const SOS_RECEIPTS_KEY = "communityMeshSosReceipts";

function loadSosReceipts() {
    try {
        const list = JSON.parse(localStorage.getItem(SOS_RECEIPTS_KEY) || "[]");
        return Array.isArray(list) ? list.filter((item) => typeof item === "string") : [];
    } catch {
        return [];
    }
}

function saveSosReceipt(syncToken) {
    if (!syncToken || typeof syncToken !== "string") return;
    const list = loadSosReceipts();
    if (!list.includes(syncToken)) {
        list.unshift(syncToken);
        localStorage.setItem(SOS_RECEIPTS_KEY, JSON.stringify(list.slice(0, 25)));
    }
}

let sosSyncPromise = null;
async function syncPendingSosReceipts() {
    if (!getAuthToken()) return;
    const receipts = loadSosReceipts();
    if (!receipts.length) return;
    if (sosSyncPromise) return sosSyncPromise;
    sosSyncPromise = apiRequest("/api/sos/rehydrate", {
        method: "POST",
        body: JSON.stringify({ receipts })
    }).catch(() => null).finally(() => {
        sosSyncPromise = null;
    });
    return sosSyncPromise;
}

function askConfirm({ title = "Confirm action", message = "", confirmLabel = "Confirm", cancelLabel = "Cancel", danger = false } = {}) {
    return new Promise((resolve) => {
        let dialog = document.getElementById("cmConfirmDialog");
        if (!dialog) {
            dialog = document.createElement("dialog");
            dialog.id = "cmConfirmDialog";
            dialog.className = "app-dialog";
            dialog.innerHTML = `
                <h3 id="cmConfirmTitle" style="margin:0 0 8px;"></h3>
                <p id="cmConfirmMessage" class="muted" style="margin:0;line-height:1.55;"></p>
                <div class="dialog-actions">
                    <button type="button" id="cmConfirmCancel" class="btn-small btn-ghost"></button>
                    <button type="button" id="cmConfirmOk" class="btn-small"></button>
                </div>`;
            document.body.appendChild(dialog);
        }
        const titleEl = document.getElementById("cmConfirmTitle");
        const msgEl = document.getElementById("cmConfirmMessage");
        const cancelBtn = document.getElementById("cmConfirmCancel");
        const okBtn = document.getElementById("cmConfirmOk");

        titleEl.textContent = title;
        msgEl.textContent = message;
        cancelBtn.textContent = cancelLabel;
        okBtn.textContent = confirmLabel;
        okBtn.className = danger ? "btn-small btn-danger" : "btn-small btn-primary";

        let settled = false;
        const finish = (result) => {
            if (settled) return;
            settled = true;
            dialog.removeEventListener("cancel", onCancel);
            if (typeof dialog.close === "function") {
                try { dialog.close(); } catch {}
            } else {
                dialog.removeAttribute("open");
            }
            resolve(result);
        };
        const onCancel = (e) => {
            e.preventDefault();
            finish(false);
        };
        cancelBtn.onclick = () => finish(false);
        okBtn.onclick = () => finish(true);
        dialog.addEventListener("cancel", onCancel);

        if (typeof dialog.showModal === "function") {
            dialog.showModal();
        } else {
            dialog.setAttribute("open", "");
        }
        okBtn.focus();
    });
}

/* ==============================
   Roles, labels and navigation
============================== */

const ROLE_LABELS = { CITIZEN: "Citizen", RESPONDER: "Rescuer", ADMIN: "Administrator" };
const ROLE_HOME = {
    CITIZEN: "user-dashboard.html",
    RESPONDER: "rescuer-dashboard.html",
    ADMIN: "admin-dashboard.html"
};
const STATUS_LABELS = {
    RECEIVED: "Submitted",
    ASSIGNED: "Assigned",
    EN_ROUTE: "Rescuer En Route",
    IN_PROGRESS: "Rescue in Progress",
    RESOLVED: "Completed",
    CANCELLED: "Cancelled"
};
const STATUS_FLOW = ["RECEIVED", "ASSIGNED", "EN_ROUTE", "IN_PROGRESS", "RESOLVED"];
const NEXT_STATUS = { ASSIGNED: "EN_ROUTE", EN_ROUTE: "IN_PROGRESS", IN_PROGRESS: "RESOLVED" };

/* Which roles may open which page. Pages not listed here are public. The API enforces the same rules. */
const EVERY_ROLE = ["CITIZEN", "RESPONDER", "ADMIN"];
const PAGE_ROLES = {
    "dashboard.html": EVERY_ROLE,
    "user-dashboard.html": ["CITIZEN"],
    "rescuer-dashboard.html": ["RESPONDER"],
    "admin-dashboard.html": ["ADMIN"],
    "response.html": ["ADMIN"],
    "admin-users.html": ["ADMIN"],
    "admin-reports.html": ["ADMIN"],
    "sos.html": EVERY_ROLE,
    "incidents.html": EVERY_ROLE,
    "mesh.html": EVERY_ROLE,
    "network-map.html": EVERY_ROLE,
    "profile.html": EVERY_ROLE
};

const NAV_LINKS = {
    GUEST: [["index.html", "Home"]],
    CITIZEN: [
        ["user-dashboard.html", "My Dashboard"],
        ["sos.html", "SOS"],
        ["incidents.html", "Incidents"],
        ["mesh.html", "Mesh Chat"],
        ["network-map.html", "Network Map"]
    ],
    RESPONDER: [
        ["rescuer-dashboard.html", "My Assignments"],
        ["incidents.html", "Incidents"],
        ["mesh.html", "Mesh Chat"],
        ["network-map.html", "Network Map"]
    ],
    ADMIN: [
        ["admin-dashboard.html", "Dashboard"],
        ["response.html", "Rescue Operations"],
        ["admin-users.html", "Users"],
        ["admin-reports.html", "Reports"],
        ["incidents.html", "Incidents"],
        ["mesh.html", "Mesh"],
        ["network-map.html", "Map"]
    ]
};

function roleLabel(role) {
    return ROLE_LABELS[role] || "Guest";
}

function homeFor(role) {
    return ROLE_HOME[role] || "index.html";
}

function currentRole() {
    const user = getCachedUser();
    return user ? user.role : null;
}

function isAdmin() {
    return currentRole() === "ADMIN";
}

function currentPageName() {
    return location.pathname.split("/").pop() || "index.html";
}

function canAccessPage(page, role) {
    const allowed = PAGE_ROLES[page];
    return !allowed || allowed.includes(role);
}

/** Accepts only known same-site pages the role may open, so a login link can never redirect elsewhere. */
function safeNextPage(next, role) {
    if (typeof next !== "string" || !Object.prototype.hasOwnProperty.call(PAGE_ROLES, next)) return null;
    return canAccessPage(next, role) ? next : null;
}

function formatDateTime(value) {
    if (!value) return "—";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

function formatMinutes(minutes) {
    if (minutes == null || Number.isNaN(Number(minutes))) return "—";
    const total = Math.round(Number(minutes));
    if (total < 60) return `${total} min`;
    const hours = Math.floor(total / 60);
    return `${hours} h ${total % 60} min`;
}

function emptyStateHtml(title, text, actionHtml) {
    return `<div class="dashboard-empty"><strong>${escapeHtml(title)}</strong><p>${escapeHtml(text)}</p>${actionHtml || ""}</div>`;
}

function errorStateHtml(message, retryCall) {
    return `<div class="dashboard-error" role="alert"><strong>Something went wrong</strong><p>${escapeHtml(message || "Please try again.")}</p>${retryCall ? `<button type="button" onclick="${retryCall}">Try again</button>` : ""}</div>`;
}

function setTextById(id, value) {
    const el = document.getElementById(id);
    if (el) {
        el.textContent = value;
        el.classList.remove("skeleton", "skeleton-number");
        el.removeAttribute("aria-label");
    }
}

/** True while someone is typing inside a container, so auto-refresh never wipes their input. */
function isEditingIn(container) {
    if (!container) return false;
    const active = document.activeElement;
    if (active && container.contains(active) && /^(TEXTAREA|INPUT|SELECT)$/.test(active.tagName)) return true;
    return Array.from(container.querySelectorAll("textarea")).some((field) => field.value.trim() !== "");
}

function buildNav(user) {
    const nav = document.querySelector("body > nav");
    if (!nav) return;
    const list = nav.querySelector("ul");
    const links = NAV_LINKS[user ? user.role : "GUEST"] || NAV_LINKS.GUEST;
    const page = currentPageName();
    if (list) {
        list.id = list.id || "mainNav";
        list.innerHTML = links.map(([href, label]) =>
            `<li><a href="${href}"${href === page ? ' class="active" aria-current="page"' : ""}>${escapeHtml(label)}</a></li>`
        ).join("");
    }
    const logo = nav.querySelector(".logo");
    if (logo) {
        logo.dataset.href = user ? homeFor(user.role) : "index.html";
        if (!logo.dataset.bound) {
            logo.dataset.bound = "true";
            logo.setAttribute("role", "link");
            logo.tabIndex = 0;
            logo.style.cursor = "pointer";
            logo.addEventListener("click", () => { location.href = logo.dataset.href; });
            logo.addEventListener("keydown", (event) => {
                if (event.key === "Enter") location.href = logo.dataset.href;
            });
        }
    }
    if (list && !nav.querySelector(".nav-toggle")) {
        const toggle = document.createElement("button");
        toggle.type = "button";
        toggle.className = "nav-toggle";
        toggle.setAttribute("aria-label", "Toggle navigation menu");
        toggle.setAttribute("aria-expanded", "false");
        toggle.setAttribute("aria-controls", list.id);
        toggle.textContent = "☰";
        toggle.addEventListener("click", () => {
            const open = nav.classList.toggle("nav-open");
            toggle.setAttribute("aria-expanded", String(open));
            toggle.textContent = open ? "✕" : "☰";
        });
        nav.insertBefore(toggle, nav.querySelector(".profile-menu"));
    }
}

function applyRoleVisibility(role) {
    document.querySelectorAll("[data-visible-to]").forEach((el) => {
        el.hidden = !el.dataset.visibleTo.split(",").includes(role || "");
    });
}

function redirectToLogin() {
    const page = currentPageName();
    location.replace("login.html?next=" + encodeURIComponent(page));
}

/**
 * Client-side page guard. The server is the real authority (every API call is authorised there);
 * this stops a signed-out or wrong-role visitor from seeing an empty dashboard shell.
 * Pages opt in with <body data-guard="ADMIN"> (roles, comma separated) or data-guard="AUTH".
 */
async function guardPage() {
    const guard = document.body.dataset.guard;
    if (!guard) return true;
    if (!getAuthToken()) {
        redirectToLogin();
        return false;
    }
    let account;
    try {
        account = await apiRequest("/api/accounts/me");
    } catch (error) {
        if (error.status === 401) {
            clearSession();
            redirectToLogin();
        } else {
            showGuardError(error.message || "Could not verify your session.");
        }
        return false;
    }
    storeSession(account);
    applyUserToProfileUi(account);
    if (guard !== "AUTH" && !guard.split(",").map((role) => role.trim()).includes(account.role)) {
        showGuardError("Your account does not have access to this page. Taking you to your dashboard…");
        setTimeout(() => location.replace(homeFor(account.role)), 1200);
        return false;
    }
    if (document.body.dataset.dispatch) {
        location.replace(homeFor(account.role));
        return false;
    }
    document.body.classList.add("guard-ok");
    return true;
}

function showGuardError(message) {
    const banner = document.createElement("div");
    banner.className = "guard-banner";
    banner.setAttribute("role", "alert");
    banner.textContent = message;
    const nav = document.querySelector("body > nav");
    if (nav && nav.parentNode) nav.parentNode.insertBefore(banner, nav.nextSibling);
    else document.body.prepend(banner);
}

function initHomePage() {
    const primary = document.getElementById("heroPrimary");
    if (!primary) return;
    const user = getCachedUser();
    const secondary = document.getElementById("heroSecondary");
    if (user) {
        primary.textContent = "Open my dashboard";
        primary.href = homeFor(user.role);
        if (secondary) {
            secondary.textContent = "Mesh communication";
            secondary.href = "mesh.html";
        }
    }
    const tracking = document.getElementById("trackingCard");
    if (tracking && user) {
        tracking.href = user.role === "ADMIN" ? "response.html" : homeFor(user.role);
    }
}

function showMessage(message) {
    let toast = document.getElementById("toast");
    if (!toast) {
        return;
    }
    toast.innerText = message;
    toast.classList.add("show");
    setTimeout(() => toast.classList.remove("show"), 3000);
}

function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        "\"": "&quot;",
        "'": "&#39;"
    })[character]);
}

function getAuthToken() {
    return localStorage.getItem(AUTH_TOKEN_KEY) || "";
}

function getCachedUser() {
    try {
        const email = localStorage.getItem(CURRENT_USER_KEY);
        const users = JSON.parse(localStorage.getItem(USERS_CACHE_KEY) || "{}");
        return email ? users[email] || null : null;
    } catch (error) {
        return null;
    }
}

function storeSession(account) {
    if (!account || !account.email) {
        return;
    }
    let users = {};
    try {
        users = JSON.parse(localStorage.getItem(USERS_CACHE_KEY) || "{}");
    } catch (error) {
        users = {};
    }
    users[account.email] = account;
    localStorage.setItem(USERS_CACHE_KEY, JSON.stringify(users));
    localStorage.setItem(CURRENT_USER_KEY, account.email);
    if (account.token) {
        localStorage.setItem(AUTH_TOKEN_KEY, account.token);
    }
}

function clearSession() {
    localStorage.removeItem(AUTH_TOKEN_KEY);
    localStorage.removeItem(CURRENT_USER_KEY);
}

async function apiRequest(path, options = {}) {
    const headers = Object.assign(
        { "Content-Type": "application/json" },
        options.headers || {}
    );
    const token = getAuthToken();
    if (token) {
        headers["X-Auth-Token"] = token;
    }

    const controller = new AbortController();
    const timeoutMs = options.timeoutMs || 15000;
    const requestOptions = Object.assign({}, options, { headers, signal: controller.signal });
    delete requestOptions.timeoutMs;
    const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
        const response = await fetch(path, requestOptions);
        let body = null;
        const text = await response.text();
        if (text) {
            try {
                body = JSON.parse(text);
            } catch (error) {
                body = { message: text };
            }
        }

        if (!response.ok) {
            const message = (body && body.message) || `Request failed (${response.status}).`;
            const error = new Error(message);
            error.status = response.status;
            error.body = body;
            throw error;
        }
        return body;
    } catch (error) {
        if (error.name === "AbortError") {
            throw new Error("The server did not respond in time. Check your connection and try again.");
        }
        if (error instanceof TypeError) {
            throw new Error("Could not reach the server. Check that Community Mesh is running and try again.");
        }
        throw error;
    } finally {
        window.clearTimeout(timeout);
    }
}

function severityClass(severity) {
    const value = (severity || "HIGH").toLowerCase();
    if (value === "critical") return "critical";
    if (value === "medium" || value === "low") return "medium";
    return "high";
}

function typeClass(type) {
    const value = (type || "").toLowerCase();
    if (value.includes("flood")) return "flood";
    if (value.includes("earth")) return "earthquake";
    if (value.includes("fire")) return "fire";
    if (value.includes("cyclone") || value.includes("rain")) return "cyclone";
    return "flood";
}

function typeEmoji(type) {
    const value = (type || "").toLowerCase();
    if (value.includes("flood")) return "🌊";
    if (value.includes("earth")) return "🌍";
    if (value.includes("fire")) return "🔥";
    if (value.includes("cyclone") || value.includes("rain")) return "🌀";
    if (value.includes("medical")) return "🏥";
    if (value.includes("trap")) return "🧱";
    if (value.includes("evac")) return "🚨";
    return "⚠";
}

function formatStatus(status) {
    const value = String(status || "").toUpperCase();
    return STATUS_LABELS[value] || value.replaceAll("_", " ");
}

function statusBadge(status) {
    const value = String(status || "UNKNOWN").toUpperCase();
    const className = value.toLowerCase().replace(/[^a-z0-9-]/g, "-");
    return `<span class="status-badge status-${className}">${escapeHtml(formatStatus(value))}</span>`;
}

function pipelineHtml(status) {
    const current = (status || "RECEIVED").toUpperCase();
    if (current === "CANCELLED") {
        return '<span class="cancelled-step">✕ Cancelled</span>';
    }
    const currentIndex = Math.max(STATUS_FLOW.indexOf(current), 0);
    return STATUS_FLOW.map((step, index) => {
        let cls = "";
        let prefix = "○ ";
        if (index < currentIndex || current === "RESOLVED") {
            cls = "done";
            prefix = "✓ ";
        } else if (index === currentIndex) {
            cls = "active-step";
            prefix = "● ";
        }
        return `<span class="${cls}">${prefix}${STATUS_LABELS[step]}</span>`;
    }).join("");
}

function requireLogin(message) {
    if (!getAuthToken()) {
        showMessage(message || "Please log in first.");
        setTimeout(() => {
            location.href = "login.html";
        }, 700);
        return false;
    }
    return true;
}

function hasResponderRole() {
    const role = getCachedUser()?.role;
    return role === "RESPONDER" || role === "ADMIN";
}

function updateRoleBasedDashboardActions() {
    applyRoleVisibility(currentRole());
}

/* ==============================
   SOS helpers used by sos.html
============================== */

let selectedEmergency = "";

function selectEmergency(type) {
    selectedEmergency = type;
    document.querySelectorAll(".type-btn").forEach((btn) => {
        const match = (btn.dataset.category || "").toLowerCase() === type.toLowerCase();
        btn.classList.toggle("selected", match);
    });
    const element = document.getElementById("selectedType");
    if (element) {
        element.innerText = "Selected Emergency: " + type;
    }
}

async function sendSOS() {
    if (!requireLogin("Please log in before sending an SOS.")) {
        return;
    }
    if (!selectedEmergency) {
        showMessage("⚠ Please select an emergency type first.");
        const typeGrid = document.querySelector(".type-grid");
        if (typeGrid) typeGrid.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
    }

    const sendButton = document.getElementById("sendSosButton");
    if (sendButton) {
        sendButton.disabled = true;
        sendButton.textContent = "Sending SOS…";
    }

    const locationInput = document.getElementById("sosLocationLabel");
    const descInput = document.getElementById("sosDescription");
    const locationLabel = locationInput && locationInput.value.trim()
        ? locationInput.value.trim()
        : "Detected device location";
    const description = descInput && descInput.value.trim()
        ? descInput.value.trim()
        : selectedEmergency + " emergency reported via Community Mesh SOS.";

    const payload = {
        category: selectedEmergency,
        description,
        severity: selectedEmergency === "Trapped" ? "CRITICAL" : "HIGH",
        locationLabel
    };
    const incidentId = Number(document.getElementById("sosIncidentSelect")?.value);
    if (incidentId > 0) payload.incidentId = incidentId;

    const getFastPosition = () => new Promise((resolve) => {
        if (!navigator.geolocation) {
            resolve(null);
            return;
        }
        let done = false;
        const timer = window.setTimeout(() => {
            if (!done) {
                done = true;
                resolve(null);
            }
        }, 1200);
        try {
            navigator.geolocation.getCurrentPosition(
                (position) => {
                    if (!done) {
                        done = true;
                        window.clearTimeout(timer);
                        resolve({ latitude: position.coords.latitude, longitude: position.coords.longitude });
                    }
                },
                () => {
                    if (!done) {
                        done = true;
                        window.clearTimeout(timer);
                        resolve(null);
                    }
                },
                { timeout: 1100, maximumAge: 60000 }
            );
        } catch {
            if (!done) {
                done = true;
                window.clearTimeout(timer);
                resolve(null);
            }
        }
    });

    try {
        const coords = await getFastPosition();
        if (coords) {
            payload.latitude = coords.latitude;
            payload.longitude = coords.longitude;
        }
        const alert = await apiRequest("/api/sos", {
            method: "POST",
            body: JSON.stringify(payload)
        });
        if (alert && alert.syncToken) {
            saveSosReceipt(alert.syncToken);
        }
        if (descInput) descInput.value = "";
        if (locationInput) locationInput.value = "";

        const banner = document.getElementById("sosSuccessBanner");
        const user = getCachedUser();
        const dashHref = user ? homeFor(user.role) : "user-dashboard.html";
        if (banner) {
            banner.innerHTML = `
                <div>
                    <strong>🚨 SOS ${escapeHtml(alert.publicCode)} Sent</strong>
                    <div class="muted">${escapeHtml(alert.category)} · ${escapeHtml(alert.locationLabel || "Location recorded")}</div>
                </div>
                <a class="btn-small btn-primary" href="${escapeHtml(dashHref)}">View on Dashboard →</a>`;
            banner.hidden = false;
        }

        showMessage("🚨 SOS " + alert.publicCode + " sent! Added to your dashboard.");
        if (typeof loadMySos === "function") {
            await loadMySos();
        }
    } catch (error) {
        showMessage(error.message || "Could not send SOS.");
    } finally {
        if (sendButton) {
            sendButton.disabled = false;
            sendButton.textContent = "SOS";
        }
    }
}

async function sendQuickReply(message) {
    try {
        const saved = await apiRequest("/api/mesh/messages", {
            method: "POST",
            body: JSON.stringify({ content: message })
        });
        appendMeshMessage(saved, getCachedUser());
        showMessage("📡 Message sent through mesh: " + message);
    } catch (error) {
        showMessage(error.message || "Could not send mesh message.");
    }
}

function filterIncidents(type) {
    const incidents = document.querySelectorAll(".incident");
    incidents.forEach((incident) => {
        if (type === "all" || incident.classList.contains(type)) {
            incident.style.display = "block";
        } else {
            incident.style.display = "none";
        }
    });
}

async function advanceResponse(button) {
    const assignmentId = button && button.dataset ? button.dataset.assignmentId : null;
    if (!assignmentId) {
        showMessage("No assignment selected.");
        return;
    }
    if (!requireLogin("Please log in as an administrator to update status.")) {
        return;
    }
    try {
        await apiRequest("/api/rescue/assignments/" + assignmentId + "/advance", { method: "POST", body: "{}" });
        showMessage("🚑 Response status updated.");
        if (typeof loadRescueTracking === "function") {
            loadRescueTracking();
            if (typeof loadAllRequests === "function") loadAllRequests();
        } else {
            setTimeout(() => location.reload(), 500);
        }
    } catch (error) {
        showMessage(error.message || "Could not update response status.");
    }
}

/* ================= PROFILE MENU ================= */

function toggleProfileMenu(event) {
    event.stopPropagation();
    const menu = document.getElementById("profileDropdown");
    const trigger = event.currentTarget || document.querySelector(".profile-trigger");
    if (!menu) return;
    const nav = document.querySelector("body > nav");
    if (nav && nav.classList.contains("nav-open")) {
        nav.classList.remove("nav-open");
        const navToggle = nav.querySelector(".nav-toggle");
        if (navToggle) {
            navToggle.setAttribute("aria-expanded", "false");
            navToggle.textContent = "☰";
        }
    }
    const open = menu.classList.toggle("open");
    if (trigger) trigger.setAttribute("aria-expanded", String(open));
}

document.addEventListener("click", function (event) {
    const menu = document.getElementById("profileDropdown");
    const wrap = document.querySelector(".profile-menu");
    if (menu && wrap && !wrap.contains(event.target)) {
        menu.classList.remove("open");
        const trigger = wrap.querySelector(".profile-trigger");
        if (trigger) trigger.setAttribute("aria-expanded", "false");
    }
});

document.addEventListener("keydown", function (event) {
    if (event.key !== "Escape") return;
    const menu = document.getElementById("profileDropdown");
    const trigger = document.querySelector(".profile-trigger");
    if (menu) menu.classList.remove("open");
    if (trigger) trigger.setAttribute("aria-expanded", "false");
});

async function logoutUser() {
    try {
        if (getAuthToken()) {
            await apiRequest("/api/accounts/logout", { method: "POST", body: "{}" });
        }
    } catch (error) {
        // Clear local session even if the server call fails.
    }
    clearSession();
    refreshProfileMenu();
    const menu = document.getElementById("profileDropdown");
    const trigger = document.querySelector(".profile-trigger");
    if (menu) menu.classList.remove("open");
    if (trigger) trigger.setAttribute("aria-expanded", "false");
    showMessage("You have been logged out.");
    const path = window.location.pathname;
    if (!path.endsWith("index.html") && path !== "/") {
        setTimeout(() => location.href = "index.html", 450);
    }
}

function applyUserToProfileUi(user) {
    const name = user ? `${user.firstName || ""} ${user.lastName || ""}`.trim() : "My Account";
    const nameEl = document.getElementById("menuUserName");
    const emailEl = document.getElementById("menuUserEmail");
    if (nameEl) nameEl.textContent = user ? (name || "My Account") : "My Account";
    if (emailEl) emailEl.textContent = user ? `${user.email} · ${roleLabel(user.role)}` : "Not logged in";

    const dropdown = document.getElementById("profileDropdown");
    if (dropdown) {
        let homeLink = dropdown.querySelector("[data-role-home]");
        if (user) {
            if (!homeLink) {
                homeLink = document.createElement("a");
                homeLink.setAttribute("data-role-home", "true");
                dropdown.insertBefore(homeLink, dropdown.querySelector('a[href="profile.html"]') || dropdown.firstChild);
            }
            homeLink.href = homeFor(user.role);
            homeLink.textContent = "🏠 My Dashboard";
        } else if (homeLink) {
            homeLink.remove();
        }

        const loginLink = dropdown.querySelector('a[data-auth-link="login"]');
        if (loginLink) {
            loginLink.href = "login.html?mode=user";
            loginLink.textContent = "↪ User Login";
        }
        let adminLoginLink = dropdown.querySelector('a[data-auth-link="admin-login"]');
        if (!adminLoginLink) {
            adminLoginLink = document.createElement("a");
            adminLoginLink.setAttribute("data-auth-link", "admin-login");
            adminLoginLink.href = "login.html?mode=admin";
            adminLoginLink.textContent = "🛡️ Admin Login";
            if (loginLink && loginLink.parentNode) {
                loginLink.parentNode.insertBefore(adminLoginLink, loginLink.nextSibling);
            } else {
                dropdown.appendChild(adminLoginLink);
            }
        }
    }
    buildNav(user);

    document.querySelectorAll('[data-auth-link="login"],[data-auth-link="admin-login"],[data-auth-link="signup"]').forEach((el) => {
        el.style.display = user ? "none" : "block";
    });
    const logout = document.getElementById("logoutButton");
    if (logout) logout.style.display = user ? "block" : "none";

    const triggerLabel = document.querySelector(".profile-trigger-label");
    if (triggerLabel) triggerLabel.textContent = user ? (user.firstName || "Profile") : "Account";

    const pName = document.getElementById("profileName");
    const pStatus = document.getElementById("profileStatus");
    const fullName = document.getElementById("profileFullName");
    const pEmail = document.getElementById("profileEmail");
    const pPhone = document.getElementById("profilePhone");
    const pRole = document.getElementById("profileRole");
    const pEmergencyName = document.getElementById("profileEmergencyName");
    const pEmergencyPhone = document.getElementById("profileEmergencyPhone");
    const pLocation = document.getElementById("profileLocation");

    if (pName) pName.textContent = user ? (name || "My Account") : "Guest User";
    if (pStatus) pStatus.textContent = user ? "You are logged in." : "You are not logged in.";
    if (fullName) fullName.textContent = user ? (name || "—") : "—";
    if (pEmail) pEmail.textContent = user ? user.email : "—";
    if (pPhone) pPhone.textContent = user && user.phone ? user.phone : "—";
    if (pRole) pRole.textContent = user ? roleLabel(user.role) : "—";
    if (pEmergencyName) pEmergencyName.textContent = user && user.emergencyContactName ? user.emergencyContactName : "—";
    if (pEmergencyPhone) pEmergencyPhone.textContent = user && user.emergencyContactPhone ? user.emergencyContactPhone : "—";
    if (pLocation) {
        pLocation.textContent = user && user.latitude != null && user.longitude != null
            ? `${Number(user.latitude).toFixed(5)}, ${Number(user.longitude).toFixed(5)}`
            : "Not shared";
    }
    updateRoleBasedDashboardActions();
    const latitudeInput = document.getElementById("profileLatitude");
    const longitudeInput = document.getElementById("profileLongitude");
    if (latitudeInput && user && user.latitude != null) latitudeInput.value = user.latitude;
    if (longitudeInput && user && user.longitude != null) longitudeInput.value = user.longitude;

    const profileLogout = document.getElementById("profileLogout");
    if (profileLogout) profileLogout.style.display = user ? "inline-block" : "none";
    const profileLogin = document.getElementById("profileLogin");
    if (profileLogin) profileLogin.style.display = user ? "none" : "inline-block";
    const profileEdit = document.getElementById("profileEditPanel");
    if (profileEdit) profileEdit.style.display = user ? "block" : "none";

    if (user) {
        const firstName = document.getElementById("editFirstName");
        const lastName = document.getElementById("editLastName");
        const phone = document.getElementById("editPhone");
        const emergencyName = document.getElementById("editEmergencyName");
        const emergencyPhone = document.getElementById("editEmergencyPhone");
        if (firstName) firstName.value = user.firstName || "";
        if (lastName) lastName.value = user.lastName || "";
        if (phone) phone.value = user.phone || "";
        if (emergencyName) emergencyName.value = user.emergencyContactName || "";
        if (emergencyPhone) emergencyPhone.value = user.emergencyContactPhone || "";
    }
}

function refreshProfileMenu() {
    applyUserToProfileUi(getCachedUser());
    updateRoleBasedDashboardActions();
}

async function refreshProfileFromServer() {
    if (!getAuthToken()) {
        refreshProfileMenu();
        return;
    }
    try {
        const account = await apiRequest("/api/accounts/me");
        storeSession(account);
        applyUserToProfileUi(account);
    } catch (error) {
        if (error.status === 401) {
            clearSession();
        }
        refreshProfileMenu();
    }
}

async function saveProfile(event) {
    if (event) event.preventDefault();
    if (!requireLogin()) return;
    const payload = {
        firstName: document.getElementById("editFirstName").value.trim(),
        lastName: document.getElementById("editLastName").value.trim(),
        phone: document.getElementById("editPhone").value.trim(),
        emergencyContactName: document.getElementById("editEmergencyName").value.trim(),
        emergencyContactPhone: document.getElementById("editEmergencyPhone").value.trim()
    };
    try {
        const account = await apiRequest("/api/accounts/me", {
            method: "PUT",
            body: JSON.stringify(payload)
        });
        storeSession(account);
        applyUserToProfileUi(account);
        showMessage("Profile updated successfully.");
    } catch (error) {
        showMessage(error.message || "Could not update profile.");
    }
}

function updateProfileLocation() {
    if (!requireLogin("Please log in before sharing your location.")) return;
    const button = document.getElementById("profileLocationButton");
    const status = document.getElementById("profileLocationStatus");
    const buttonText = "Share current GPS location with your profile";
    const setStatus = (message) => {
        if (status) status.textContent = message;
    };
    const finish = () => {
        if (button) {
            button.disabled = false;
            button.textContent = buttonText;
        }
    };
    if (!navigator.geolocation) {
        const message = !window.isSecureContext
            ? "GPS is blocked because this page is not secure. Use localhost on this computer or configure HTTPS; you can also save coordinates manually below."
            : "GPS is not available in this browser. You can save coordinates manually below.";
        setStatus(message);
        showMessage(message);
        return;
    }
    if (button) {
        button.disabled = true;
        button.textContent = "Getting location...";
    }
    setStatus("Waiting for location permission and GPS...");
    try {
        navigator.geolocation.getCurrentPosition(async (position) => {
            try {
                const account = await apiRequest("/api/accounts/me", {
                    method: "PUT",
                    body: JSON.stringify({
                        latitude: position.coords.latitude,
                        longitude: position.coords.longitude
                    })
                });
                storeSession(account);
                applyUserToProfileUi(account);
                setStatus("Location saved to your profile.");
                showMessage("Profile location updated.");
            } catch (error) {
                const message = error.message || "Could not save your profile location.";
                setStatus(message);
                showMessage(message);
            } finally {
                finish();
            }
        }, (error) => {
            let message;
            if (error.code === error.PERMISSION_DENIED) {
                message = "Location permission was denied. Allow location access in your browser settings, then try again.";
            } else if (error.code === error.POSITION_UNAVAILABLE) {
                message = "Your device could not determine its location. Check that location services are enabled.";
            } else if (error.code === error.TIMEOUT) {
                message = "Location request timed out. Check your GPS signal and try again.";
            } else {
                message = "Your location could not be determined. Check browser permissions and try again.";
            }
            setStatus(message);
            showMessage(message);
            finish();
        }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
    } catch (error) {
        const message = "The browser could not start location access. Check site permissions and try again.";
        setStatus(message);
        showMessage(message);
        finish();
    }
}

async function saveProfileLocation(event) {
    if (event) event.preventDefault();
    if (!requireLogin("Please log in before saving your location.")) return;

    const latitudeInput = document.getElementById("profileLatitude");
    const longitudeInput = document.getElementById("profileLongitude");
    if (!latitudeInput?.value.trim() || !longitudeInput?.value.trim()) {
        const message = "Enter both latitude and longitude.";
        const status = document.getElementById("profileLocationStatus");
        if (status) status.textContent = message;
        showMessage(message);
        return;
    }
    const latitude = Number(latitudeInput?.value);
    const longitude = Number(longitudeInput?.value);
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90
            || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
        const message = "Enter a valid latitude (-90 to 90) and longitude (-180 to 180).";
        const status = document.getElementById("profileLocationStatus");
        if (status) status.textContent = message;
        showMessage(message);
        return;
    }

    const button = document.getElementById("profileManualLocationButton");
    const status = document.getElementById("profileLocationStatus");
    if (button) {
        button.disabled = true;
        button.textContent = "Saving coordinates...";
    }
    try {
        const account = await apiRequest("/api/accounts/me", {
            method: "PUT",
            body: JSON.stringify({ latitude, longitude })
        });
        storeSession(account);
        applyUserToProfileUi(account);
        if (status) status.textContent = "Coordinates saved to your profile.";
        showMessage("Profile location updated.");
    } catch (error) {
        const message = error.message || "Could not save your profile location.";
        if (status) status.textContent = message;
        showMessage(message);
    } finally {
        if (button) {
            button.disabled = false;
            button.textContent = "Save coordinates";
        }
    }
}

/* ==============================
   Page loaders
============================== */

let dashboardLoadInProgress = false;
let dashboardRefreshTimer;

async function loadDashboard(options = {}) {
    const incidentsEl = document.getElementById("incidents");
    if (!incidentsEl && !document.getElementById("sosCount")) {
        return;
    }
    if (dashboardLoadInProgress) return;
    dashboardLoadInProgress = true;
    const refreshButton = document.getElementById("dashboardRefreshButton");
    const statusEl = document.getElementById("dashboardUpdatedAt");
    if (refreshButton) refreshButton.disabled = true;
    ["dashboardIncidentGrid", "dashboardSosGrid"].forEach((id) => {
        const grid = document.getElementById(id);
        if (grid) grid.setAttribute("aria-busy", "true");
    });
    try {
        await syncPendingSosReceipts();
        const stats = await apiRequest("/api/dashboard");
        const setText = (id, value) => {
            const el = document.getElementById(id);
            if (el) {
                el.textContent = value;
                el.classList.remove("skeleton", "skeleton-number");
                el.removeAttribute("aria-label");
            }
        };
        setText("incidents", stats.activeIncidents ?? 0);
        setText("sosCount", stats.activeSos ?? 0);
        setText("nodes", stats.activeNodes ?? 0);
        setText("teamsDeployed", stats.teamsDeployed ?? 0);
        setText("statReceived", stats.received ?? 0);
        setText("statAssigned", stats.assigned ?? 0);
        setText("statInProgress", stats.inProgress ?? 0);
        setText("statResolved", stats.resolved ?? 0);
        setText("statEnRoute", stats.enRoute ?? 0);
        setText("statPending", stats.pendingRequests ?? 0);
        setText("statCompleted", stats.completedRescues ?? 0);
        setText("statAvailable", stats.availableRescuers ?? 0);
        const activityEl = document.getElementById("dashboardActivity");
        if (activityEl && Array.isArray(stats.recentActivity)) {
            activityEl.innerHTML = stats.recentActivity.map((entry) => `<li><span>${escapeHtml(actionLabel(entry.action))}</span><small>${escapeHtml(entry.actorName)} · ${escapeHtml(formatDateTime(entry.createdAt))}</small><em>${escapeHtml(entry.details || "")}</em></li>`).join("")
                || "<li class=\"muted\">No activity recorded yet.</li>";
        }

        const grid = document.getElementById("dashboardIncidentGrid");
        if (grid && Array.isArray(stats.recentIncidents)) {
            grid.innerHTML = stats.recentIncidents.map((incident) => `
                <div class="incident-card ${typeClass(incident.type)}">
                    <span class="severity ${severityClass(incident.severity)}">${escapeHtml(incident.severity)}</span>
                    <h3>${typeEmoji(incident.type)} ${escapeHtml(incident.title)}</h3>
                    <p>${escapeHtml(incident.description || incident.sector)}</p>
                    <p>${statusBadge(incident.status)}</p>
                    <strong>${incident.activeSosCount || 0} SOS requests</strong>
                </div>
            `).join("") || `<div class="dashboard-empty"><strong>No active incidents</strong><p>New incidents reported to Community Mesh will appear here.</p><a href="incidents.html">View incidents</a></div>`;
            grid.dataset.loaded = "true";
        }
        const sosGrid = document.getElementById("dashboardSosGrid");
        if (sosGrid && Array.isArray(stats.recentSosAlerts)) {
            sosGrid.innerHTML = stats.recentSosAlerts.map((alert) => `
                <div class="incident-card ${typeClass(alert.category)}">
                    <span class="severity ${severityClass(alert.severity)}">${escapeHtml(alert.severity)}</span>
                    <h3>🆘 ${escapeHtml(alert.publicCode)} — ${escapeHtml(alert.category)}</h3>
                    <p>Reported by ${escapeHtml(alert.reporterName || "Community member")}</p>
                    <p>${escapeHtml(alert.description || "Emergency reported")}</p>
                    ${alert.locationLabel ? `<p><strong>Location:</strong> ${escapeHtml(alert.locationLabel)}</p>` : ""}
                    <p>Status: ${statusBadge(alert.status)}</p>
                    ${alert.latitude != null && alert.longitude != null
                        ? `<p>GPS: ${Number(alert.latitude).toFixed(5)}, ${Number(alert.longitude).toFixed(5)}</p>`
                        : ""}
                </div>
            `).join("") || `<div class="dashboard-empty"><strong>No active SOS requests</strong><p>There are no open emergency requests right now.</p><a href="sos.html">Open SOS page</a></div>`;
            sosGrid.dataset.loaded = "true";
        }
        if (statusEl) statusEl.textContent = `Live data · Updated ${new Date().toLocaleTimeString()}. Refreshes every 15 seconds.`;
    } catch (error) {
        ["incidents", "sosCount", "nodes", "teamsDeployed", "statReceived", "statAssigned", "statInProgress", "statResolved", "statEnRoute", "statPending", "statCompleted", "statAvailable"].forEach((id) => {
            const metric = document.getElementById(id);
            if (metric && metric.classList.contains("skeleton")) {
                metric.textContent = "—";
                metric.classList.remove("skeleton", "skeleton-number");
                metric.removeAttribute("aria-label");
            }
        });
        const grid = document.getElementById("dashboardIncidentGrid");
        const sosGrid = document.getElementById("dashboardSosGrid");
        const showError = (element, title) => {
            if (!element || element.dataset.loaded === "true") return;
            element.innerHTML = `<div class="dashboard-error" role="alert"><strong>${escapeHtml(title)}</strong><p>${escapeHtml(error.message || "Please try again.")}</p><button type="button" onclick="loadDashboard({ notifyOnError: true })">Try again</button></div>`;
        };
        showError(grid, "Could not load incidents.");
        showError(sosGrid, "Could not load SOS requests.");
        if (statusEl) statusEl.textContent = "Live data is temporarily unavailable.";
        if (options.notifyOnError) showMessage(error.message || "Could not refresh dashboard.");
    } finally {
        ["dashboardIncidentGrid", "dashboardSosGrid"].forEach((id) => {
            const grid = document.getElementById(id);
            if (grid) grid.setAttribute("aria-busy", "false");
        });
        if (refreshButton) refreshButton.disabled = false;
        dashboardLoadInProgress = false;
    }
}

async function loadIncidentsPage() {
    const grid = document.getElementById("incidentLiveGrid");
    if (!grid) return;
    if (!grid.dataset.actionsBound) {
        grid.addEventListener("click", async (event) => {
            const button = event.target instanceof Element
                ? event.target.closest("button[data-incident-action]")
                : null;
            if (!button) return;
            const id = button.dataset.incidentId;
            if (!id || !requireLogin("Administrator login required.")) return;
            try {
                if (button.dataset.incidentAction === "archive") {
                    const confirmed = await askConfirm({
                        title: "Archive Incident",
                        message: "Archive this incident? It will be hidden from active lists.",
                        confirmLabel: "Archive",
                        danger: true
                    });
                    if (!confirmed) return;
                    await apiRequest("/api/incidents/" + encodeURIComponent(id), { method: "DELETE" });
                    showMessage("Incident archived.");
                } else {
                    await apiRequest("/api/incidents/" + encodeURIComponent(id), {
                        method: "PUT",
                        body: JSON.stringify({ status: "RESOLVED" })
                    });
                    showMessage("Incident marked resolved.");
                }
                loadIncidentsPage();
                loadDashboard();
            } catch (error) {
                showMessage(error.message || "Could not update incident.");
            }
        });
        grid.dataset.actionsBound = "true";
    }
    try {
        const incidents = await apiRequest("/api/incidents");
        grid.innerHTML = incidents.map((incident) => `
            <div class="incident-card ${typeClass(incident.type)} incident ${typeClass(incident.type)}">
                <span class="severity ${severityClass(incident.severity)}">${escapeHtml(incident.severity)}</span>
                <h3>${typeEmoji(incident.type)} ${escapeHtml(incident.type)}</h3>
                <p>${escapeHtml(incident.sector)}</p>
                <hr>
                <p>Status: <strong>${escapeHtml(incident.status)}</strong></p>
                ${isAdmin() ? `<p>Active SOS: <strong>${incident.activeSosCount || 0}</strong></p>
                <p>Response teams: <strong>${incident.responseTeamCount || 0}</strong></p>` : ""}
                <details>
                    <summary>View incident details</summary>
                    <p><strong>${escapeHtml(incident.title)}</strong></p>
                    <p>${escapeHtml(incident.description || "No description provided.")}</p>
                    ${incident.latitude == null || incident.longitude == null ? "" : `<p>Location: ${escapeHtml(incident.latitude)}, ${escapeHtml(incident.longitude)}</p>`}
                </details>
                ${isAdmin() && incident.status !== "RESOLVED" && incident.status !== "ARCHIVED"
                    ? `<button type="button" data-incident-action="resolve" data-incident-id="${escapeHtml(incident.id)}">Resolve</button>` : ""}
                ${isAdmin() && incident.status !== "ARCHIVED"
                    ? `<button type="button" data-incident-action="archive" data-incident-id="${escapeHtml(incident.id)}">Archive</button>` : ""}
            </div>
        `).join("") || "<p>No incidents available.</p>";
    } catch (error) {
        grid.textContent = error.message || "Could not load incidents.";
    }
}

function appendMeshMessage(message, currentUser) {
    const box = document.getElementById("meshMessages");
    if (!box || !message) return;
    if (message.id != null && box.querySelector(`[data-message-id="${message.id}"]`)) return;
    const empty = box.querySelector(".empty-state");
    if (empty) empty.remove();
    const mine = currentUser && message.senderName &&
        (`${currentUser.firstName || ""} ${currentUser.lastName || ""}`.trim() === message.senderName);
    const div = document.createElement("div");
    div.className = "message " + (mine ? "sent" : "received");
    if (message.id != null) div.dataset.messageId = String(message.id);
    div.innerHTML = `
        <strong>${escapeHtml(message.senderName || "Node")}</strong>
        <p>${escapeHtml(message.content)}</p>
        <small>${escapeHtml(message.deliveryStatus || "STORED")} • ${escapeHtml(message.hopCount || 1)} hops</small>
    `;
    box.appendChild(div);
    box.scrollTop = box.scrollHeight;
}

async function refreshMeshMessagesHttp() {
    const box = document.getElementById("meshMessages");
    if (!box) return;
    const user = getCachedUser();
    const messages = await apiRequest("/api/mesh/messages");
    if (messages.length) {
        messages.forEach((message) => appendMeshMessage(message, user));
    } else if (!box.children.length) {
        box.innerHTML = "<p class=\"empty-state\">No messages yet. Send a quick reply to start the conversation.</p>";
    }
}

async function loadMeshCommunication() {
    const box = document.getElementById("meshMessages");
    if (!box) return;
    const user = getCachedUser();
    try {
        const messages = await apiRequest("/api/mesh/messages");
        box.innerHTML = "";
        if (messages.length) messages.forEach((message) => appendMeshMessage(message, user));
        else box.innerHTML = "<p class=\"empty-state\">No messages yet. Send a quick reply to start the conversation.</p>";

        const status = await apiRequest("/api/mesh/status");
        const online = document.getElementById("meshOnlineStatus");
        if (online) {
            online.textContent = "● " + (status.connectedClients || 0) + " connected";
        }

        if (window.__meshSocket && (window.__meshSocket.readyState === WebSocket.OPEN || window.__meshSocket.readyState === WebSocket.CONNECTING)) {
            return;
        }

        const protocol = location.protocol === "https:" ? "wss" : "ws";
        const token = getAuthToken();
        const socket = new WebSocket(`${protocol}://${location.host}/ws/mesh${token ? ("?token=" + encodeURIComponent(token)) : ""}`);
        let opened = false;
        socket.onopen = () => {
            opened = true;
            if (online) online.textContent = "● Connected";
            window.clearInterval(window.__meshPollTimer);
        };
        socket.onmessage = (event) => {
            try {
                const data = JSON.parse(event.data);
                if (data.type === "mesh-message") {
                    appendMeshMessage(data.payload, getCachedUser());
                } else if (data.type === "error") {
                    showMessage(data.message || "The mesh message could not be sent.");
                }
            } catch (error) {
                // Ignore malformed frames.
            }
        };
        socket.onerror = () => {
            if (online) online.textContent = opened ? "● Connection issue" : "● HTTP Sync";
        };
        socket.onclose = () => {
            if (online) online.textContent = opened ? "● Reconnecting…" : "● HTTP Sync";
            window.clearInterval(window.__meshPollTimer);
            if (!opened) {
                window.__meshPollTimer = window.setInterval(() => {
                    if (document.visibilityState === "visible") refreshMeshMessagesHttp().catch(() => {});
                }, 5000);
                return;
            }
            window.clearTimeout(window.__meshReconnectTimer);
            window.__meshReconnectTimer = window.setTimeout(() => {
                if (document.visibilityState === "visible") loadMeshCommunication();
            }, 3000);
        };
        window.__meshSocket = socket;
    } catch (error) {
        box.innerHTML = `<div class="dashboard-error" role="alert"><p>${escapeHtml(error.message || "Could not load mesh messages.")}</p><button type="button" onclick="loadMeshCommunication()">Try again</button></div>`;
    }
}

async function sendMeshChat(event) {
    if (event) event.preventDefault();
    const input = document.getElementById("meshInput");
    if (!input) return;
    const content = input.value.trim();
    if (!content) return;
    try {
        const saved = await apiRequest("/api/mesh/messages", {
            method: "POST",
            body: JSON.stringify({ content })
        });
        appendMeshMessage(saved, getCachedUser());
        input.value = "";
        showMessage("Message sent.");
    } catch (error) {
        showMessage(error.message || "Could not send message.");
    }
}

async function loadNetworkMapData(map, createMarkerIcon) {
    try {
        const data = await apiRequest("/api/map");
        window.__meshMarkerLayer = window.__meshMarkerLayer || L.layerGroup().addTo(map);
        window.__meshMarkerLayer.clearLayers();
        (data.sosAlerts || []).forEach((alert) => {
            if (alert.latitude == null || alert.longitude == null) return;
            L.marker([alert.latitude, alert.longitude], {
                icon: createMarkerIcon("#ff5252", "🆘")
            }).addTo(window.__meshMarkerLayer || map).bindPopup(`<strong>${escapeHtml(alert.publicCode)}</strong><br>${escapeHtml(alert.category)}<br>${escapeHtml(alert.status)}`);
        });
        (data.teams || []).forEach((team) => {
            if (team.latitude == null || team.longitude == null) return;
            L.marker([team.latitude, team.longitude], {
                icon: createMarkerIcon("#00e676", "🚑")
            }).addTo(window.__meshMarkerLayer || map).bindPopup(`<strong>${escapeHtml(team.name)}</strong><br>${escapeHtml(team.specialty)}<br>${escapeHtml(team.status)}`);
        });
        (data.nodes || []).forEach((node) => {
            if (node.latitude == null || node.longitude == null) return;
            L.marker([node.latitude, node.longitude], {
                icon: createMarkerIcon("#00d9ff", "📡")
            }).addTo(window.__meshMarkerLayer || map).bindPopup(`<strong>${escapeHtml(node.displayName)}</strong><br>${escapeHtml(node.nodeType)}<br>${escapeHtml(node.status)}`);
        });
        (data.incidents || []).forEach((incident) => {
            if (incident.latitude == null || incident.longitude == null) return;
            L.circleMarker([incident.latitude, incident.longitude], {
                radius: 18,
                color: "#ffb300",
                fillColor: "#ffb300",
                fillOpacity: 0.2
            }).addTo(window.__meshMarkerLayer || map).bindPopup(`<strong>${escapeHtml(incident.title)}</strong><br>${escapeHtml(incident.status)}`);
        });
    } catch (error) {
        showMessage(error.message || "Could not load map data.");
    }
}


/* ==============================
   Request tracking (requester view)
============================== */

function trackingStepperHtml(status, timeline) {
    const events = Array.isArray(timeline) ? timeline : [];
    const firstAt = {};
    events.forEach((entry) => {
        if (!firstAt[entry.status]) firstAt[entry.status] = entry.at;
    });
    const cancelled = status === "CANCELLED";
    let reached = STATUS_FLOW.indexOf(status);
    if (cancelled) {
        reached = 0;
        events.forEach((entry) => { reached = Math.max(reached, STATUS_FLOW.indexOf(entry.status)); });
    }
    const steps = STATUS_FLOW.map((step, index) => {
        let state = "todo";
        let icon = "○";
        if (index < reached || (index === reached && (status === "RESOLVED" || cancelled))) {
            state = "done";
            icon = "✓";
        } else if (index === reached) {
            state = "current";
            icon = "●";
        }
        const when = firstAt[step] ? formatDateTime(firstAt[step]) : (state === "todo" ? "Pending" : "");
        return `<li class="track-step ${state}"${state === "current" ? ' aria-current="step"' : ""}>
            <span class="track-dot" aria-hidden="true">${icon}</span>
            <span class="track-text"><strong>${escapeHtml(STATUS_LABELS[step])}</strong><small>${escapeHtml(when)}</small></span>
        </li>`;
    });
    if (cancelled) {
        steps.push(`<li class="track-step cancelled" aria-current="step">
            <span class="track-dot" aria-hidden="true">✕</span>
            <span class="track-text"><strong>Cancelled</strong><small>${escapeHtml(formatDateTime(firstAt.CANCELLED))}</small></span>
        </li>`);
    }
    return `<ol class="track-steps" aria-label="Request progress">${steps.join("")}</ol>`;
}

function trackingNotesHtml(timeline) {
    const notes = (Array.isArray(timeline) ? timeline : []).filter((entry) => entry.note);
    if (!notes.length) return "";
    return `<div class="track-updates"><h4>Updates</h4><ul>${notes.map((entry) => `
        <li><small>${escapeHtml(formatDateTime(entry.at))} · ${escapeHtml(entry.by || "Team")}</small><span>${escapeHtml(entry.note)}</span></li>`).join("")}</ul></div>`;
}

function renderTrackingCard(request) {
    const rescuer = request.rescuer;
    let rescuerHtml = "";
    if (rescuer) {
        rescuerHtml = `<div class="track-rescuer"><span aria-hidden="true">🚑</span><div><strong>${escapeHtml(rescuer.teamName)}</strong><small>${escapeHtml(rescuer.specialty || "Rescue team")} · assigned to your request</small></div></div>`;
    } else if (request.status === "RECEIVED") {
        rescuerHtml = `<p class="track-waiting">Your request has been received. Waiting for dispatch to assign a rescuer. If it is safe, stay where you are and keep this page open.</p>`;
    }
    return `<article class="track-card" data-request-id="${escapeHtml(request.id)}">
        <header class="track-head">
            <div><span class="track-code">${escapeHtml(request.publicCode)}</span><h3>${typeEmoji(request.category)} ${escapeHtml(request.category)}</h3></div>
            <div class="track-badges"><span class="severity ${severityClass(request.severity)}">${escapeHtml(request.severity || "HIGH")}</span>${statusBadge(request.status)}</div>
        </header>
        <p class="track-meta">Submitted ${escapeHtml(formatDateTime(request.createdAt))}${request.locationLabel ? ` · ${escapeHtml(request.locationLabel)}` : ""}</p>
        ${request.description ? `<p class="track-desc">${escapeHtml(request.description)}</p>` : ""}
        ${trackingStepperHtml(request.status, request.timeline)}
        ${rescuerHtml}
        ${trackingNotesHtml(request.timeline)}
        ${request.cancellable ? `<div class="track-actions"><button type="button" class="btn-small btn-danger" data-cancel-request="${escapeHtml(request.id)}">Cancel request</button></div>` : ""}
    </article>`;
}

function refreshTrackingViews() {
    if (typeof loadCitizenDashboard === "function") loadCitizenDashboard();
    if (typeof loadMySos === "function") loadMySos();
}

document.addEventListener("click", async (event) => {
    const button = event.target instanceof Element ? event.target.closest("[data-cancel-request]") : null;
    if (!button) return;
    const confirmed = await askConfirm({
        title: "Cancel SOS Request",
        message: "Cancel this emergency request? Only do this if you no longer need help.",
        confirmLabel: "Cancel Request",
        danger: true
    });
    if (!confirmed) return;
    button.disabled = true;
    try {
        await apiRequest("/api/sos/" + encodeURIComponent(button.dataset.cancelRequest) + "/cancel", { method: "POST", body: "{}" });
        showMessage("Your request has been cancelled.");
    } catch (error) {
        showMessage(error.message || "Could not cancel the request.");
    }
    refreshTrackingViews();
});

let citizenRefreshTimer;

async function loadCitizenDashboard() {
    const activeEl = document.getElementById("citizenActive");
    if (!activeEl) return;
    const historyEl = document.getElementById("citizenHistory");
    const updatedEl = document.getElementById("citizenUpdatedAt");
    try {
        await syncPendingSosReceipts();
        const requests = await apiRequest("/api/sos/mine");
        const open = requests.filter((item) => item.status !== "RESOLVED" && item.status !== "CANCELLED");
        const closed = requests.filter((item) => item.status === "RESOLVED" || item.status === "CANCELLED");
        activeEl.innerHTML = open.length
            ? open.map(renderTrackingCard).join("")
            : emptyStateHtml("No active requests", "If you need emergency help, send an SOS and you will be able to follow its progress here.", `<a class="btn-link" href="sos.html">Send an SOS</a>`);
        if (historyEl) {
            historyEl.innerHTML = closed.length
                ? closed.map(renderTrackingCard).join("")
                : emptyStateHtml("No past requests", "Completed and cancelled requests will be listed here.");
        }
        setTextById("citizenOpenCount", open.length);
        setTextById("citizenClosedCount", closed.length);
        setTextById("citizenTotalCount", requests.length);
        if (updatedEl) updatedEl.textContent = `Live status · updated ${new Date().toLocaleTimeString()} · refreshes every 10 seconds`;
    } catch (error) {
        activeEl.innerHTML = errorStateHtml(error.message, "loadCitizenDashboard()");
        if (updatedEl) updatedEl.textContent = "Live status is temporarily unavailable.";
    }
    if (!citizenRefreshTimer) {
        citizenRefreshTimer = window.setInterval(() => {
            if (document.visibilityState === "visible") loadCitizenDashboard();
        }, 10000);
    }
}

/* ==============================
   Rescuer dashboard
============================== */

let rescuerRefreshTimer;

function renderRescuerProfile(profile) {
    const el = document.getElementById("rescuerProfile");
    if (!el) return;
    const team = profile.team;
    if (!team) {
        el.innerHTML = `<div class="notice notice-warn" role="status"><strong>Your account is not linked to a rescue team yet</strong><p>An administrator needs to link you to a team before you can receive assignments.</p></div>`;
        return;
    }
    const deployed = team.status === "DEPLOYED";
    const offline = team.status === "OFFLINE";
    el.innerHTML = `<div class="rescuer-team">
        <div><span class="muted">Your team</span><h3>${escapeHtml(team.name)}</h3><p>${escapeHtml(team.specialty || "Rescue team")} · ${escapeHtml(team.memberCount)} member${team.memberCount === 1 ? "" : "s"}</p></div>
        <div class="availability">
            <div>${statusBadge(team.status)}</div>
            <button type="button" class="btn-small" data-availability="${offline ? "AVAILABLE" : "OFFLINE"}"${deployed ? ' disabled title="Finish your active assignment first"' : ""}>${offline ? "Go available" : "Go offline"}</button>
            <button type="button" class="btn-small btn-ghost" data-share-location>📍 Update my location</button>
        </div>
    </div>`;
}

function mapLink(latitude, longitude) {
    const lat = Number(latitude).toFixed(6);
    const lon = Number(longitude).toFixed(6);
    return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=17/${lat}/${lon}`;
}

function renderRescuerCard(item) {
    const next = NEXT_STATUS[item.status];
    const phone = item.requesterPhone ? `<a href="tel:${escapeHtml(item.requesterPhone)}">${escapeHtml(item.requesterPhone)}</a>` : "Not provided";
    const emergency = item.emergencyContactName || item.emergencyContactPhone
        ? `${escapeHtml(item.emergencyContactName || "Emergency contact")}${item.emergencyContactPhone ? ` · <a href="tel:${escapeHtml(item.emergencyContactPhone)}">${escapeHtml(item.emergencyContactPhone)}</a>` : ""}`
        : "Not provided";
    const location = item.latitude != null && item.longitude != null
        ? `<a href="${mapLink(item.latitude, item.longitude)}" target="_blank" rel="noopener noreferrer">${Number(item.latitude).toFixed(5)}, ${Number(item.longitude).toFixed(5)} ↗</a>`
        : "Not provided";
    return `<article class="track-card" data-assignment-id="${escapeHtml(item.assignmentId)}">
        <header class="track-head">
            <div><span class="track-code">${escapeHtml(item.publicCode)}</span><h3>${typeEmoji(item.category)} ${escapeHtml(item.category)}</h3></div>
            <div class="track-badges"><span class="severity ${severityClass(item.severity)}">${escapeHtml(item.severity || "HIGH")}</span>${statusBadge(item.status)}</div>
        </header>
        ${item.description ? `<p class="track-desc">${escapeHtml(item.description)}</p>` : ""}
        <dl class="detail-list">
            <div><dt>Requester</dt><dd>${escapeHtml(item.requesterName || "—")}</dd></div>
            <div><dt>Phone</dt><dd>${phone}</dd></div>
            <div><dt>Emergency contact</dt><dd>${emergency}</dd></div>
            <div><dt>Location</dt><dd>${escapeHtml(item.locationLabel || "")}${item.locationLabel ? " · " : ""}${location}</dd></div>
            ${item.internalNotes ? `<div><dt>Dispatch notes</dt><dd>${escapeHtml(item.internalNotes)}</dd></div>` : ""}
        </dl>
        ${trackingStepperHtml(item.status, item.timeline)}
        ${trackingNotesHtml(item.timeline)}
        ${next ? `<form class="rescuer-update" data-update-form data-assignment-id="${escapeHtml(item.assignmentId)}" data-next="${next}">
            <label for="note-${escapeHtml(item.assignmentId)}">Update note <small>(the requester will see this)</small></label>
            <textarea id="note-${escapeHtml(item.assignmentId)}" name="note" rows="2" maxlength="500" placeholder="e.g. Arriving in about 10 minutes"></textarea>
            <label class="check"><input type="checkbox" name="share"> Share my current location with this update</label>
            <p class="form-error" data-form-error role="alert" hidden></p>
            <div class="track-actions">
                <button type="submit" class="btn-small btn-primary" data-action="advance">Mark as ${escapeHtml(STATUS_LABELS[next])}</button>
                <button type="submit" class="btn-small btn-ghost" data-action="note">Post note only</button>
            </div>
        </form>` : ""}
    </article>`;
}

function renderRescuerHistoryRow(item) {
    return `<div class="history-row">
        <div><strong>${escapeHtml(item.publicCode)}</strong> <span>${typeEmoji(item.category)} ${escapeHtml(item.category)}</span></div>
        <div>${statusBadge(item.status)}</div>
        <small>${escapeHtml(formatDateTime(item.updatedAt))}</small>
    </div>`;
}

async function loadRescuerDashboard(options = {}) {
    const profileEl = document.getElementById("rescuerProfile");
    if (!profileEl) return;
    const activeEl = document.getElementById("rescuerActive");
    const historyEl = document.getElementById("rescuerHistory");
    try {
        const [profile, requests] = await Promise.all([
            apiRequest("/api/rescuer/me"),
            apiRequest("/api/rescuer/assignments")
        ]);
        renderRescuerProfile(profile);
        const open = requests.filter((item) => item.open);
        const closed = requests.filter((item) => !item.open);
        if (activeEl && (options.force || !isEditingIn(activeEl))) {
            activeEl.innerHTML = open.length
                ? open.map(renderRescuerCard).join("")
                : emptyStateHtml(
                    profile.team ? "No active assignments" : "Nothing assigned yet",
                    profile.team ? "When dispatch assigns a request to your team it will appear here. Keep yourself marked as available to receive work." : "Once an administrator links your account to a team, assignments will appear here.");
        }
        if (historyEl) {
            historyEl.innerHTML = closed.length
                ? closed.map(renderRescuerHistoryRow).join("")
                : emptyStateHtml("No history yet", "Completed and cancelled assignments will be listed here.");
        }
        setTextById("rescuerActiveCount", profile.activeCount);
        setTextById("rescuerCompletedCount", profile.completedCount);
        setTextById("rescuerCancelledCount", profile.cancelledCount);
        setTextById("rescuerAvgTime", formatMinutes(profile.averageResolutionMinutes));
        setTextById("rescuerUpdatedAt", `Updated ${new Date().toLocaleTimeString()} · refreshes every 15 seconds`);
    } catch (error) {
        if (activeEl && !isEditingIn(activeEl)) activeEl.innerHTML = errorStateHtml(error.message, "loadRescuerDashboard({ force: true })");
    }
    if (!rescuerRefreshTimer) {
        rescuerRefreshTimer = window.setInterval(() => {
            if (document.visibilityState === "visible") loadRescuerDashboard();
        }, 15000);
    }
}

function currentPosition() {
    return new Promise((resolve, reject) => {
        if (!navigator.geolocation) {
            reject(new Error("This browser cannot share location."));
            return;
        }
        navigator.geolocation.getCurrentPosition(
            (position) => resolve({ latitude: position.coords.latitude, longitude: position.coords.longitude }),
            (error) => reject(new Error(error.code === 1 ? "Location permission was denied." : "Could not get your location.")),
            { enableHighAccuracy: true, timeout: 10000 }
        );
    });
}

function bindRescuerActions() {
    const root = document.getElementById("rescuerProfile");
    if (!root || root.dataset.bound) return;
    root.dataset.bound = "true";
    root.addEventListener("click", async (event) => {
        const target = event.target instanceof Element ? event.target : null;
        if (!target) return;
        const availability = target.closest("[data-availability]");
        const share = target.closest("[data-share-location]");
        try {
            if (availability) {
                availability.disabled = true;
                await apiRequest("/api/rescuer/availability", { method: "PUT", body: JSON.stringify({ status: availability.dataset.availability }) });
                showMessage(availability.dataset.availability === "AVAILABLE" ? "You are now available for assignments." : "You are now offline.");
                loadRescuerDashboard({ force: true });
            } else if (share) {
                share.disabled = true;
                const position = await currentPosition();
                await apiRequest("/api/rescuer/location", { method: "PUT", body: JSON.stringify(position) });
                showMessage("Your location was updated.");
                share.disabled = false;
            }
        } catch (error) {
            showMessage(error.message || "Could not update your status.");
            loadRescuerDashboard({ force: true });
        }
    });
    const active = document.getElementById("rescuerActive");
    if (active) {
        active.addEventListener("submit", async (event) => {
            const form = event.target instanceof Element ? event.target.closest("[data-update-form]") : null;
            if (!form) return;
            event.preventDefault();
            const submitter = event.submitter;
            const advance = !submitter || submitter.dataset.action !== "note";
            const note = form.elements.note.value.trim();
            const errorEl = form.querySelector("[data-form-error]");
            errorEl.hidden = true;
            if (!advance && !note && !form.elements.share.checked) {
                errorEl.textContent = "Write a note or share your location before posting an update.";
                errorEl.hidden = false;
                return;
            }
            if (advance && form.dataset.next === "RESOLVED") {
                const confirmed = await askConfirm({
                    title: "Complete Rescue",
                    message: "Mark this rescue as completed? The requester will be told it is finished.",
                    confirmLabel: "Mark Completed"
                });
                if (!confirmed) return;
            }
            const buttons = form.querySelectorAll("button");
            buttons.forEach((button) => { button.disabled = true; });
            const body = {};
            if (advance) body.status = form.dataset.next;
            if (note) body.note = note;
            try {
                if (form.elements.share.checked) {
                    try {
                        Object.assign(body, await currentPosition());
                    } catch (locationError) {
                        showMessage(`${locationError.message} Sending the update without your location.`);
                    }
                }
                await apiRequest("/api/rescuer/assignments/" + encodeURIComponent(form.dataset.assignmentId) + "/status", {
                    method: "PUT",
                    body: JSON.stringify(body)
                });
                showMessage(advance ? "Status updated." : "Note posted.");
                form.elements.note.value = "";
                loadRescuerDashboard({ force: true });
            } catch (error) {
                errorEl.textContent = error.message || "Could not send the update.";
                errorEl.hidden = false;
                buttons.forEach((button) => { button.disabled = false; });
            }
        });
    }
}

/* ==============================
   Admin: rescue operations
============================== */

function closeActionDialog() {
    const dialog = document.getElementById("actionDialog");
    if (!dialog) return;
    if (typeof dialog.close === "function") dialog.close();
    else dialog.removeAttribute("open");
}

function openActionDialog({ title, intro, fieldsHtml, submitLabel, onSubmit }) {
    const dialog = document.getElementById("actionDialog");
    const form = document.getElementById("actionForm");
    if (!dialog || !form) return;
    document.getElementById("actionTitle").textContent = title;
    document.getElementById("actionIntro").textContent = intro || "";
    document.getElementById("actionFields").innerHTML = fieldsHtml;
    const errorEl = document.getElementById("actionError");
    const submit = document.getElementById("actionSubmit");
    errorEl.hidden = true;
    submit.disabled = false;
    submit.textContent = submitLabel || "Save";
    form.onsubmit = async (event) => {
        event.preventDefault();
        submit.disabled = true;
        errorEl.hidden = true;
        try {
            await onSubmit(new FormData(form));
            closeActionDialog();
        } catch (error) {
            errorEl.textContent = error.message || "Could not save the change.";
            errorEl.hidden = false;
            submit.disabled = false;
        }
    };
    document.getElementById("actionCancel").onclick = closeActionDialog;
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
}

async function availableTeamOptions(excludeTeamId) {
    const teams = await apiRequest("/api/rescue/teams");
    const free = teams.filter((team) => team.status === "AVAILABLE" && team.id !== excludeTeamId);
    return free.map((team) => `<option value="${escapeHtml(team.id)}">${escapeHtml(team.name)} — ${escapeHtml(team.specialty || "")}</option>`).join("");
}

function reloadOperations() {
    loadRescueTracking();
    loadAllRequests();
    if (typeof loadAssignOptions === "function") loadAssignOptions();
}

let assignmentsCache = [];

async function loadRescueTracking() {
    const list = document.getElementById("responseLiveList");
    if (!list) return;
    try {
        await syncPendingSosReceipts();
        const [assignments, stats] = await Promise.all([
            apiRequest("/api/rescue/assignments"),
            apiRequest("/api/dashboard")
        ]);
        assignmentsCache = assignments;
        setTextById("rescueReceived", stats.received ?? 0);
        setTextById("rescueAssigned", stats.assigned ?? 0);
        setTextById("rescueEnRoute", stats.enRoute ?? 0);
        setTextById("rescueInProgress", stats.inProgress ?? 0);
        setTextById("rescueResolved", stats.resolved ?? 0);

        list.innerHTML = assignments.map((item) => {
            const closed = item.status === "RESOLVED" || item.status === "CANCELLED";
            const next = NEXT_STATUS[item.status];
            return `<div class="response-card">
                <div class="response-header">
                    <strong>SOS #${escapeHtml(item.sosPublicCode)}</strong>
                    <span><span class="severity ${severityClass(item.severity)}">${escapeHtml(item.severity || "HIGH")}</span> ${statusBadge(item.status)}</span>
                </div>
                <p>${typeEmoji(item.category)} ${escapeHtml(item.category || "Emergency")}</p>
                <div class="pipeline">${pipelineHtml(item.status)}</div>
                <p class="team">🚑 Assigned Team: ${escapeHtml(item.teamName || "Unassigned")}</p>
                ${item.notes ? `<p>Dispatch notes: ${escapeHtml(item.notes)}</p>` : ""}
                ${closed ? "" : `<div class="track-actions">
                    ${next ? `<button type="button" class="btn-small btn-primary" data-admin-action="advance" data-assignment-id="${escapeHtml(item.id)}">Advance to ${escapeHtml(STATUS_LABELS[next])}</button>` : ""}
                    <button type="button" class="btn-small" data-admin-action="reassign" data-assignment-id="${escapeHtml(item.id)}">Reassign</button>
                    <button type="button" class="btn-small btn-ghost" data-admin-action="status" data-assignment-id="${escapeHtml(item.id)}">Set status…</button>
                </div>`}
            </div>`;
        }).join("") || emptyStateHtml("No rescue assignments yet", "Assignments will appear here when a rescue team is assigned to an SOS.");
        bindOperationActions();
    } catch (error) {
        list.innerHTML = errorStateHtml(error.message || "Could not load rescue tracking.", "loadRescueTracking()");
    }
}

function bindOperationActions() {
    const list = document.getElementById("responseLiveList");
    if (!list || list.dataset.bound) return;
    list.dataset.bound = "true";
    list.addEventListener("click", async (event) => {
        const button = event.target instanceof Element ? event.target.closest("[data-admin-action]") : null;
        if (!button) return;
        const id = Number(button.dataset.assignmentId);
        const item = assignmentsCache.find((entry) => entry.id === id);
        if (!item) return;
        if (button.dataset.adminAction === "advance") {
            await advanceResponse(button);
            loadAllRequests();
        } else if (button.dataset.adminAction === "reassign") {
            const options = await availableTeamOptions(item.teamId).catch(() => "");
            openActionDialog({
                title: `Reassign ${item.sosPublicCode}`,
                intro: options ? "Choose an available team. The request goes back to “Assigned” for the new team." : "No other team is available right now.",
                fieldsHtml: `<label for="dlgTeam">New team</label><select id="dlgTeam" name="teamId" class="form-control" required>${options}</select>
                    <label for="dlgNotes">Dispatch notes (internal)</label><textarea id="dlgNotes" name="notes" class="form-control" rows="2" maxlength="255"></textarea>`,
                submitLabel: "Reassign",
                onSubmit: async (data) => {
                    await apiRequest(`/api/rescue/assignments/${id}/reassign`, {
                        method: "POST",
                        body: JSON.stringify({ teamId: Number(data.get("teamId")), notes: data.get("notes") })
                    });
                    showMessage("Request reassigned.");
                    reloadOperations();
                }
            });
        } else if (button.dataset.adminAction === "status") {
            const currentStage = STATUS_FLOW.indexOf(item.status);
            const options = STATUS_FLOW.filter((status, index) => index > currentStage && status !== "RECEIVED")
                .concat(["CANCELLED"])
                .map((status) => `<option value="${status}">${escapeHtml(STATUS_LABELS[status])}</option>`).join("");
            openActionDialog({
                title: `Set status for ${item.sosPublicCode}`,
                intro: "Admin override. You can move forward or cancel, but not go back.",
                fieldsHtml: `<label for="dlgStatus">New status</label><select id="dlgStatus" name="status" class="form-control">${options}</select>
                    <label for="dlgNote">Note for the requester (optional)</label><textarea id="dlgNote" name="note" class="form-control" rows="2" maxlength="500"></textarea>`,
                submitLabel: "Apply status",
                onSubmit: async (data) => {
                    await apiRequest(`/api/rescue/assignments/${id}/status`, {
                        method: "PUT",
                        body: JSON.stringify({ status: data.get("status"), note: data.get("note") })
                    });
                    showMessage("Status updated.");
                    reloadOperations();
                }
            });
        }
    });
}

let allRequestsCache = [];

async function loadAllRequests() {
    const body = document.getElementById("allRequestsBody");
    if (!body) return;
    try {
        await syncPendingSosReceipts();
        allRequestsCache = await apiRequest("/api/sos");
        renderAllRequests();
    } catch (error) {
        body.innerHTML = `<tr><td colspan="8">${errorStateHtml(error.message, "loadAllRequests()")}</td></tr>`;
    }
}

function renderAllRequests() {
    const body = document.getElementById("allRequestsBody");
    if (!body) return;
    const filter = (document.getElementById("requestFilter") || {}).value || "ALL";
    const rows = allRequestsCache.filter((item) => {
        if (filter === "ALL") return true;
        if (filter === "OPEN") return item.status !== "RESOLVED" && item.status !== "CANCELLED";
        return item.status === filter;
    });
    body.innerHTML = rows.map((item) => `<tr>
        <td data-label="Code"><strong>${escapeHtml(item.publicCode)}</strong></td>
        <td data-label="Category">${typeEmoji(item.category)} ${escapeHtml(item.category)}</td>
        <td data-label="Severity"><span class="severity ${severityClass(item.severity)}">${escapeHtml(item.severity)}</span></td>
        <td data-label="Requester">${escapeHtml(item.reporterName || "—")}</td>
        <td data-label="Status">${statusBadge(item.status)}</td>
        <td data-label="Team">${escapeHtml(item.assignedTeamName || "—")}</td>
        <td data-label="Created">${escapeHtml(formatDateTime(item.createdAt))}</td>
        <td data-label="Actions">${item.status === "RECEIVED"
            ? `<button type="button" class="btn-small btn-primary" data-request-action="assign" data-id="${escapeHtml(item.id)}">Assign</button>
               <button type="button" class="btn-small btn-danger" data-request-action="cancel" data-id="${escapeHtml(item.id)}">Cancel</button>`
            : (item.status === "RESOLVED" || item.status === "CANCELLED" ? "—" : "<small>See assignment below</small>")}</td>
    </tr>`).join("") || `<tr><td colspan="8">${emptyStateHtml("No requests match this filter", "Try a different status filter.")}</td></tr>`;
    if (!body.dataset.bound) {
        body.dataset.bound = "true";
        body.addEventListener("click", async (event) => {
            const button = event.target instanceof Element ? event.target.closest("[data-request-action]") : null;
            if (!button) return;
            if (button.dataset.requestAction === "assign") {
                const select = document.getElementById("assignSosSelect");
                if (select) {
                    select.value = button.dataset.id;
                    document.getElementById("assignPanel").scrollIntoView({ behavior: "smooth", block: "center" });
                    const team = document.getElementById("assignTeamSelect");
                    if (team) team.focus();
                }
            } else {
                const confirmed = await askConfirm({
                    title: "Cancel SOS Request",
                    message: "Cancel this request? The requester will see it as cancelled.",
                    confirmLabel: "Cancel Request",
                    danger: true
                });
                if (confirmed) {
                    try {
                        await apiRequest(`/api/sos/${encodeURIComponent(button.dataset.id)}/status`, { method: "PUT", body: JSON.stringify({ status: "CANCELLED" }) });
                        showMessage("Request cancelled.");
                        reloadOperations();
                    } catch (error) {
                        showMessage(error.message || "Could not cancel the request.");
                    }
                }
            }
        });
    }
}

/* ==============================
   Admin: users
============================== */

function renderUserRow(user, teams, me) {
    const self = me && me.id === user.id;
    const name = `${user.firstName || ""} ${user.lastName || ""}`.trim();
    const roleOptions = ["CITIZEN", "RESPONDER", "ADMIN"].map((role) =>
        `<option value="${role}"${role === user.role ? " selected" : ""}>${escapeHtml(roleLabel(role))}</option>`).join("");
    const teamSelect = user.role === "RESPONDER"
        ? `<select class="form-control" data-user-team aria-label="Team for ${escapeHtml(name)}"><option value="">— No team —</option>${teams.map((team) =>
            `<option value="${escapeHtml(team.id)}"${team.id === user.rescueTeamId ? " selected" : ""}>${escapeHtml(team.name)}</option>`).join("")}</select>`
        : "—";
    return `<tr data-user-id="${escapeHtml(user.id)}" data-user-name="${escapeHtml(name)}">
        <td data-label="User"><strong>${escapeHtml(name)}</strong>${self ? " <small>(you)</small>" : ""}<small class="block">${escapeHtml(user.email)}${user.phone ? " · " + escapeHtml(user.phone) : ""}</small></td>
        <td data-label="Role"><select class="form-control" data-user-role aria-label="Role for ${escapeHtml(name)}"${self ? " disabled" : ""}>${roleOptions}</select></td>
        <td data-label="Team">${teamSelect}</td>
        <td data-label="Status"><span class="status-badge ${user.enabled ? "status-available" : "status-cancelled"}">${user.enabled ? "Active" : "Disabled"}</span></td>
        <td data-label="Last active">${escapeHtml(formatDateTime(user.lastSeenAt))}</td>
        <td data-label="Actions">${self ? "—" : `<button type="button" class="btn-small ${user.enabled ? "btn-danger" : ""}" data-user-toggle="${user.enabled ? "false" : "true"}">${user.enabled ? "Disable" : "Enable"}</button>`}</td>
    </tr>`;
}

async function loadAdminUsers() {
    const body = document.getElementById("usersBody");
    if (!body) return;
    const filterEl = document.getElementById("userRoleFilter");
    const filter = filterEl ? filterEl.value : "";
    try {
        const [users, teams] = await Promise.all([
            apiRequest("/api/admin/users" + (filter ? "?role=" + encodeURIComponent(filter) : "")),
            apiRequest("/api/rescue/teams")
        ]);
        const me = getCachedUser();
        body.innerHTML = users.map((user) => renderUserRow(user, teams, me)).join("")
            || `<tr><td colspan="6">${emptyStateHtml("No users found", "Try a different role filter.")}</td></tr>`;
        setTextById("usersCount", `${users.length} user${users.length === 1 ? "" : "s"}`);
    } catch (error) {
        body.innerHTML = `<tr><td colspan="6">${errorStateHtml(error.message, "loadAdminUsers()")}</td></tr>`;
    }
    if (!body.dataset.bound) {
        body.dataset.bound = "true";
        body.addEventListener("change", async (event) => {
            const select = event.target instanceof Element ? event.target : null;
            const row = select ? select.closest("tr[data-user-id]") : null;
            if (!select || !row) return;
            const id = row.dataset.userId;
            try {
                if (select.matches("[data-user-role]")) {
                    const label = roleLabel(select.value);
                    const warning = select.value === "ADMIN" ? " They will get full administrator access." : "";
                    const confirmed = await askConfirm({
                        title: "Change User Role",
                        message: `Change ${row.dataset.userName} to ${label}?${warning}`,
                        confirmLabel: "Change Role",
                        danger: select.value === "ADMIN"
                    });
                    if (!confirmed) { loadAdminUsers(); return; }
                    await apiRequest(`/api/admin/users/${id}/role`, { method: "PUT", body: JSON.stringify({ role: select.value }) });
                    showMessage(`${row.dataset.userName} is now ${label}.`);
                } else if (select.matches("[data-user-team]")) {
                    await apiRequest(`/api/admin/users/${id}/team`, { method: "PUT", body: JSON.stringify({ teamId: select.value ? Number(select.value) : null }) });
                    showMessage("Team updated.");
                }
            } catch (error) {
                showMessage(error.message || "Could not update the user.");
            }
            loadAdminUsers();
        });
        body.addEventListener("click", async (event) => {
            const button = event.target instanceof Element ? event.target.closest("[data-user-toggle]") : null;
            const row = button ? button.closest("tr[data-user-id]") : null;
            if (!button || !row) return;
            const enable = button.dataset.userToggle === "true";
            const confirmed = await askConfirm({
                title: `${enable ? "Enable" : "Disable"} Account`,
                message: `${enable ? "Enable" : "Disable"} ${row.dataset.userName}?${enable ? "" : " They will be signed out immediately."}`,
                confirmLabel: enable ? "Enable" : "Disable",
                danger: !enable
            });
            if (!confirmed) return;
            try {
                await apiRequest(`/api/admin/users/${row.dataset.userId}/enabled`, { method: "PUT", body: JSON.stringify({ enabled: enable }) });
                showMessage(enable ? "Account enabled." : "Account disabled.");
            } catch (error) {
                showMessage(error.message || "Could not update the account.");
            }
            loadAdminUsers();
        });
    }
}

/* ==============================
   Admin: reports and activity log
============================== */

const ACTION_LABELS = {
    SOS_CREATED: "SOS created", SOS_CANCELLED: "SOS cancelled", STATUS_CHANGED: "Status changed",
    ASSIGNED: "Team assigned", REASSIGNED: "Team reassigned", TEAM_REGISTERED: "Team registered",
    ROLE_CHANGED: "Role changed", USER_ENABLED: "Account enabled", USER_DISABLED: "Account disabled",
    TEAM_LINKED: "Rescuer linked to team", TEAM_UNLINKED: "Rescuer unlinked", AVAILABILITY_CHANGED: "Availability changed",
    NOTE_ADDED: "Progress note", INCIDENT_CREATED: "Incident created", INCIDENT_UPDATED: "Incident updated", INCIDENT_ARCHIVED: "Incident archived"
};

function actionLabel(action) {
    return ACTION_LABELS[action] || String(action || "").replaceAll("_", " ").toLowerCase();
}

function barsHtml(counts, labelFn) {
    const entries = Object.entries(counts || {});
    const max = Math.max(1, ...entries.map(([, value]) => Number(value)));
    return entries.map(([key, value]) => `<div class="bar-row"><span>${escapeHtml(labelFn ? labelFn(key) : key)}</span>
        <div class="bar" aria-hidden="true"><i style="width:${Math.round((Number(value) / max) * 100)}%"></i></div><b>${escapeHtml(value)}</b></div>`).join("")
        || "<p class=\"muted\">No data yet.</p>";
}

function activityRowsHtml(entries) {
    return entries.map((entry) => `<tr>
        <td data-label="When">${escapeHtml(formatDateTime(entry.createdAt))}</td>
        <td data-label="Who">${escapeHtml(entry.actorName)} <small>(${escapeHtml(roleLabel(entry.actorRole))})</small></td>
        <td data-label="Action">${escapeHtml(actionLabel(entry.action))}</td>
        <td data-label="Details">${escapeHtml(entry.details || "")}</td>
    </tr>`).join("");
}

async function loadAdminReports() {
    const summary = document.getElementById("reportSummary");
    if (!summary) return;
    const logBody = document.getElementById("activityBody");
    try {
        const [report, activity] = await Promise.all([
            apiRequest("/api/admin/reports"),
            apiRequest("/api/admin/activity?limit=50")
        ]);
        summary.innerHTML = [
            ["Total requests", report.totalRequests],
            ["Completed", report.byStatus.RESOLVED],
            ["Cancelled", report.byStatus.CANCELLED],
            ["Avg. time to complete", formatMinutes(report.averageResolutionMinutes)]
        ].map(([label, value]) => `<div class="card stat-tile"><h3>${escapeHtml(label)}</h3><p class="stat-number">${escapeHtml(value)}</p></div>`).join("");
        document.getElementById("reportStatus").innerHTML = barsHtml(report.byStatus, formatStatus);
        document.getElementById("reportCategory").innerHTML = barsHtml(report.byCategory);
        document.getElementById("reportSeverity").innerHTML = barsHtml(report.bySeverity);
        document.getElementById("reportUsers").innerHTML = barsHtml(report.usersByRole, roleLabel);
        document.getElementById("reportTeams").innerHTML = report.teams.map((team) => `<tr>
            <td data-label="Team"><strong>${escapeHtml(team.name)}</strong></td>
            <td data-label="Specialty">${escapeHtml(team.specialty)}</td>
            <td data-label="Status">${statusBadge(team.status)}</td>
            <td data-label="Active">${escapeHtml(team.active)}</td>
            <td data-label="Completed">${escapeHtml(team.completed)}</td></tr>`).join("")
            || `<tr><td colspan="5">${emptyStateHtml("No teams registered", "Register a team from Rescue Operations.")}</td></tr>`;
        if (logBody) {
            logBody.innerHTML = activity.length ? activityRowsHtml(activity)
                : `<tr><td colspan="4">${emptyStateHtml("No activity recorded yet", "Actions such as assignments and role changes are listed here.")}</td></tr>`;
        }
    } catch (error) {
        summary.innerHTML = errorStateHtml(error.message, "loadAdminReports()");
    }
}

function initAmbientVisuals() {
    if (!document.querySelector(".mesh-ambient")) {
        const layer = document.createElement("div");
        layer.className = "mesh-ambient";
        layer.setAttribute("aria-hidden", "true");

        const auroraCyan = document.createElement("div");
        auroraCyan.className = "mesh-aurora mesh-aurora-cyan";
        const auroraRed = document.createElement("div");
        auroraRed.className = "mesh-aurora mesh-aurora-red";
        const gridOverlay = document.createElement("div");
        gridOverlay.className = "mesh-grid-overlay";

        layer.append(auroraCyan, auroraRed, gridOverlay);

        const bubbles = [
            { size: 42, left: "6%", dur: "22s", delay: "-4s", sway: "24px", op: "0.38", alert: false },
            { size: 88, left: "14%", dur: "28s", delay: "-14s", sway: "-30px", op: "0.26", alert: false },
            { size: 28, left: "22%", dur: "18s", delay: "-7s", sway: "18px", op: "0.42", alert: true },
            { size: 64, left: "33%", dur: "25s", delay: "-19s", sway: "28px", op: "0.30", alert: false },
            { size: 118, left: "46%", dur: "32s", delay: "-11s", sway: "-34px", op: "0.22", alert: false },
            { size: 36, left: "58%", dur: "20s", delay: "-2s", sway: "22px", op: "0.40", alert: false },
            { size: 74, left: "69%", dur: "26s", delay: "-16s", sway: "-24px", op: "0.28", alert: true },
            { size: 48, left: "79%", dur: "21s", delay: "-9s", sway: "26px", op: "0.36", alert: false },
            { size: 96, left: "88%", dur: "29s", delay: "-21s", sway: "-28px", op: "0.24", alert: false },
            { size: 26, left: "94%", dur: "17s", delay: "-5s", sway: "16px", op: "0.42", alert: false },
            { size: 54, left: "41%", dur: "24s", delay: "-13s", sway: "20px", op: "0.32", alert: false },
            { size: 68, left: "74%", dur: "27s", delay: "-3s", sway: "-22px", op: "0.28", alert: false }
        ];

        bubbles.forEach((cfg) => {
            const bubble = document.createElement("span");
            bubble.className = cfg.alert ? "mesh-bubble bubble-alert" : "mesh-bubble";
            bubble.style.width = `${cfg.size}px`;
            bubble.style.height = `${cfg.size}px`;
            bubble.style.left = cfg.left;
            bubble.style.setProperty("--dur", cfg.dur);
            bubble.style.setProperty("--delay", cfg.delay);
            bubble.style.setProperty("--sway", cfg.sway);
            bubble.style.setProperty("--max-op", cfg.op);
            layer.appendChild(bubble);
        });

        document.body.prepend(layer);
    }

    if (document.body.dataset.guard) return;

    const revealTargets = document.querySelectorAll(".feature-card, .flow-step");
    if (!revealTargets.length) return;

    const reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion || typeof IntersectionObserver === "undefined") {
        revealTargets.forEach((el) => el.classList.add("cm-visible"));
        return;
    }

    const observer = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
            if (entry.isIntersecting) {
                entry.target.classList.add("cm-visible");
                observer.unobserve(entry.target);
            }
        });
    }, { threshold: 0.08, rootMargin: "0px 0px -24px 0px" });

    revealTargets.forEach((el, index) => {
        const rect = el.getBoundingClientRect();
        if (rect.top < window.innerHeight * 0.95) {
            el.classList.add("cm-visible");
            return;
        }
        el.classList.add("cm-reveal");
        el.style.transitionDelay = `${Math.min((index % 6) * 55, 275)}ms`;
        observer.observe(el);
    });
}

window.addEventListener("load", () => {
    if (window.location.pathname.endsWith("index.html") || window.location.pathname.endsWith("/")) {
        setTimeout(() => showMessage("📡 Community Mesh system is online."), 1000);
    }
});

document.addEventListener("DOMContentLoaded", async () => {
    initAmbientVisuals();
    const toast = document.getElementById("toast");
    if (toast) {
        toast.setAttribute("role", "status");
        toast.setAttribute("aria-live", "polite");
    }
    buildNav(getCachedUser());
    applyRoleVisibility(currentRole());

    const profileLocationStatus = document.getElementById("profileLocationStatus");
    if (profileLocationStatus && !window.isSecureContext) {
        profileLocationStatus.textContent = "This HTTP address does not allow browser GPS. Use localhost on this computer or HTTPS, or enter coordinates manually below.";
    }

    if (document.body.dataset.guard) {
        if (!(await guardPage())) return;
    } else {
        await refreshProfileFromServer();
    }
    applyRoleVisibility(currentRole());
    initHomePage();
    bindRescuerActions();

    loadDashboard();
    loadIncidentsPage();
    loadRescueTracking();
    loadAllRequests();
    if (typeof loadAssignOptions === "function") loadAssignOptions();
    loadMeshCommunication();
    loadCitizenDashboard();
    loadRescuerDashboard();
    loadAdminUsers();
    loadAdminReports();
    if (document.getElementById("dashboardIncidentGrid") && !dashboardRefreshTimer) {
        dashboardRefreshTimer = window.setInterval(() => {
            if (document.visibilityState === "visible") loadDashboard();
        }, 15000);
    }
});
