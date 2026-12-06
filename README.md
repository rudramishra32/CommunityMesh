# 🌐 Community Mesh Network
### Local Wi-Fi Based Emergency Response & Community Coordination System

<p align="center">
  A local-network emergency response platform designed to help communities coordinate SOS requests, rescue operations, incident reporting, and communication when mobile networks are unreliable.
</p>

---

## 📌 Overview

**Community Mesh Network** is a community-based emergency response and coordination platform that operates over a shared Wi-Fi network or mobile hotspot.

The system provides a centralised platform where citizens can raise emergency SOS requests, responders can manage rescue assignments, and administrators can coordinate emergency operations through a unified dashboard.

It is designed to support communication and coordination within a local community when conventional mobile connectivity is unavailable or unreliable.

### 🎯 Project Objectives

- Enable citizens to report emergencies through SOS requests.
- Improve coordination between citizens, responders, and administrators.
- Provide real-time updates on rescue operations.
- Support incident management and community communication.
- Allow access from multiple devices connected to the same local network.

---

## ✨ Key Features

### 🔐 Authentication & User Management
- Secure signup and login.
- Encrypted password storage.
- Session-token-based authentication.
- Role-based access control.
- Citizen, Responder, and Administrator accounts.
- User profiles and emergency contacts.

### 🚨 SOS Emergency Management
- Create emergency SOS requests.
- Specify emergency category, severity, description, and location.
- Track request status through a live timeline.
- View and manage emergency requests according to user permissions.

### 🚑 Rescue Team Coordination
- Assign and reassign rescue teams.
- Track rescue operation progress.
- Allow responders to update assigned work.
- Monitor rescue status and team activities.

**Rescue Workflow:**

`Submitted → Assigned → En Route → In Progress → Completed`

An SOS request can also be cancelled.

### 📍 Incident Management
- Create and manage incidents.
- Maintain incident records.
- Support incident archiving.
- Coordinate incident-related activities.

### 💬 Community Communication
- Local community messaging.
- WebSocket-based communication.
- Communication between devices connected to the same network.

### 📊 Administration & Monitoring
- Dashboard statistics.
- Activity logs.
- Reports and administrative controls.
- User and rescue-team management.
- Network-node management.
- Network map visualisation.

---

## 👥 User Roles & Permissions

| Capability | Citizen | Responder | Administrator |
|---|:---:|:---:|:---:|
| Signup and login | ✅ | ✅ | ✅ |
| Edit own profile | ✅ | ✅ | ✅ |
| Create SOS requests | ✅ | ✅ | ✅ |
| View own SOS requests | ✅ | — | — |
| View assigned rescue work | — | ✅ | ✅ |
| Update rescue progress | — | ✅ | ✅ |
| Manage users and teams | — | — | ✅ |
| Manage incidents | — | — | ✅ |
| Manage network nodes | — | — | ✅ |
| View reports and activity logs | — | — | ✅ |

---

## 🛠️ Technology Stack

| Technology | Purpose |
|---|---|
| Java 17+ | Core application development |
| Spring Boot | Backend application framework |
| Spring Web | REST API development |
| Spring Security / Custom Authentication | Authentication and access control |
| H2 Database | Local database storage |
| WebSocket | Real-time communication |
| HTML, CSS, JavaScript | Frontend development |
| Leaflet / OpenStreetMap | Network map visualisation |
| Maven | Dependency and build management |

---

## 🏗️ Project Architecture

The application follows a modular backend structure that separates major functional responsibilities.

```text
CommunityMesh/
│
├── src/
│   └── main/
│       ├── java/org/example/mesh2/
│       │   ├── account/       # Accounts and profiles
│       │   ├── auth/          # Authentication and access control
│       │   ├── sos/           # Emergency SOS management
│       │   ├── incident/      # Incident management
│       │   ├── rescue/        # Rescue teams and assignments
│       │   ├── mesh/          # Messaging and WebSocket
│       │   ├── node/          # Network-node management
│       │   ├── dashboard/     # Dashboard and statistics
│       │   └── config/        # Application configuration
│       │
│       └── resources/
│           └── static/        # HTML, CSS, JavaScript and docs
│
├── scripts/
│   ├── provision-admin.ps1
│   └── smoke-test.ps1
│
├── pom.xml
└── README.md
```

---

## 🚀 Getting Started

### Prerequisites

Make sure the following software is installed:

- Java Development Kit (JDK) 17 or later.
- Apache Maven 3.9 or later.
- IntelliJ IDEA or another Java IDE.
- Git (optional, for cloning the repository).

### 1. Clone the Repository

```bash
git clone YOUR_REPOSITORY_URL
```

### 2. Open the Project

Open the project folder containing `pom.xml` in IntelliJ IDEA and allow Maven to import the dependencies.

### 3. Run the Application

From the project root directory, execute:

```bash
mvn spring-boot:run
```

### 4. Open the Application

Once the application starts, open:

```text
http://localhost:18082/
```

To stop the application, press `Ctrl + C` in the terminal.

---

## 📱 Access from Multiple Devices

The application can be accessed from other devices connected to the same Wi-Fi network or mobile hotspot.

1. Start the Spring Boot application on the host laptop.
2. Connect the laptop and mobile device to the same network.
3. Find the laptop's local IPv4 address.
4. Open the application using the laptop's IP address and port.

Example:

```text
http://<LAPTOP-IP>:18082/mesh.html
```

**Note:** `localhost` refers to the device being used. Therefore, a phone must use the laptop's local network IP address rather than `localhost`.

Depending on the network configuration, firewall permissions or device-isolation settings may need adjustment.

---

## 🧪 Testing & Verification

The project includes automated tests and manual verification procedures.

### Run Automated Tests

```bash
mvn test
```

The test suite covers areas including:

- Application startup.
- Login rate limiting.
- Access control.
- SOS request visibility.
- Rescue workflow.
- Administrator authorisation.

### Run the HTTP Smoke Test

Start the application with demo data enabled, then execute:

```powershell
.\scripts\smoke-test.ps1
```

The smoke test expects the demo accounts to be available and creates sample records for testing.

### Manual End-to-End Testing

1. Sign in as a Citizen and create an SOS request.
2. Sign in as an Administrator and assign a rescue team.
3. Sign in as the assigned Responder and update the rescue status.
4. Return to the Citizen dashboard and verify the SOS timeline.
5. Open the community messaging feature on another connected device and test communication.

---

## 🔌 API Overview

The backend exposes REST APIs for the following functional modules:

| Module | Responsibility |
|---|---|
| Accounts | Signup, login and profile management |
| SOS | Emergency request creation and tracking |
| Incidents | Incident creation and administration |
| Rescue | Team assignments and progress updates |
| Messaging | Community communication |
| Dashboard | Statistics and monitoring |
| Administration | User management and reports |
| Nodes | Network-node management |

Protected write requests use the following authentication header:

```http
X-Auth-Token: <authentication-token>
```

---

## ⚙️ Database & Demo Configuration

The application uses an embedded H2 database for local development.

Demo data is optional and can be enabled using:

```powershell
$env:MESH_SEED_DEMO_DATA = "true"
mvn spring-boot:run
```

Demo records are inserted only when the database contains no users.

For a fresh local database, the first administrator can be provisioned using:

```powershell
.\scripts\provision-admin.ps1
```

The provisioning script generates a one-time password. Store it securely.

**Security:** Never publish real passwords, tokens, private IP addresses, or database credentials in a public repository.

---

## 🔒 Security Considerations & Limitations

- The application is designed for local-network demonstrations and development.
- It uses a central Spring Boot server rather than phone-to-phone or multi-hop radio communication.
- It does not automatically contact real emergency services.
- The H2 console is disabled by default.
- Local database credentials must never be exposed outside a private development environment.
- Sessions are stored in browser localStorage.
- WebSocket authentication currently uses a URL query parameter.
- HTTPS, stronger session handling, and additional rate limiting should be implemented before production deployment.
- Map imagery requires internet connectivity when using external OpenStreetMap tile services.

---

## 🔮 Future Improvements

Potential areas for further development include:

- Stronger authentication and session management.
- Improved offline-first functionality.
- Enhanced network monitoring.
- Additional emergency notification mechanisms.
- Better deployment and production security.
- Expanded reporting and analytics.

---

## 🎓 Project Information

**Project Name:** Community Mesh Network

**Project Domain:** Emergency Response & Community Communication

**Project Type:** Academic / Software Development Project

**Primary Technologies:** Java, Spring Boot, H2, HTML, CSS, JavaScript and WebSocket.

**Development Goal:** Build a local-network platform that supports emergency reporting, rescue coordination, and communication within a community.

---

<p align="center">
  <b>Built to explore how technology can improve community emergency coordination.</b>
</p>
