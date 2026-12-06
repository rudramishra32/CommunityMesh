package org.example.mesh2.dashboard;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.example.mesh2.account.UserAccount;
import org.example.mesh2.account.UserAccountRepository;
import org.example.mesh2.account.UserRole;
import org.example.mesh2.audit.ActivityLogService;
import org.example.mesh2.common.RequestContext;
import org.example.mesh2.incident.IncidentDtos.IncidentResponse;
import org.example.mesh2.incident.IncidentRepository;
import org.example.mesh2.incident.IncidentService;
import org.example.mesh2.mesh.MeshService;
import org.example.mesh2.node.NetworkNodeRepository;
import org.example.mesh2.node.NodeDtos.NodeResponse;
import org.example.mesh2.rescue.RescueAssignment;
import org.example.mesh2.rescue.RescueAssignmentRepository;
import org.example.mesh2.rescue.RescueDtos.TeamResponse;
import org.example.mesh2.rescue.RescueTeamRepository;
import org.example.mesh2.sos.SosAlert;
import org.example.mesh2.sos.SosAlertRepository;
import org.example.mesh2.sos.SosDtos.SosResponse;
import org.example.mesh2.sos.SosStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class DashboardService {
    private final SosAlertRepository sosAlerts;
    private final IncidentRepository incidents;
    private final IncidentService incidentService;
    private final RescueTeamRepository teams;
    private final RescueAssignmentRepository assignments;
    private final NetworkNodeRepository nodes;
    private final UserAccountRepository accounts;
    private final MeshService meshService;
    private final ActivityLogService activity;

    public DashboardService(SosAlertRepository sosAlerts, IncidentRepository incidents, IncidentService incidentService,
                            RescueTeamRepository teams, RescueAssignmentRepository assignments,
                            NetworkNodeRepository nodes, UserAccountRepository accounts,
                            MeshService meshService, ActivityLogService activity) {
        this.sosAlerts = sosAlerts;
        this.incidents = incidents;
        this.incidentService = incidentService;
        this.teams = teams;
        this.assignments = assignments;
        this.nodes = nodes;
        this.accounts = accounts;
        this.meshService = meshService;
        this.activity = activity;
    }

    /** System-wide statistics. Administrators only. */
    @Transactional(readOnly = true)
    public Map<String, Object> stats() {
        RequestContext.requireRole(UserRole.ADMIN);
        List<SosStatus> closedSosStatuses = List.of(SosStatus.RESOLVED, SosStatus.CANCELLED);
        long activeSos = sosAlerts.countByStatusNotIn(closedSosStatuses);
        long received = sosAlerts.countByStatus(SosStatus.RECEIVED);
        long resolved = sosAlerts.countByStatus(SosStatus.RESOLVED);
        long available = teams.countByStatusIgnoreCase("AVAILABLE");

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("activeIncidents", incidents.countByStatusIgnoreCaseNot("ARCHIVED") - incidents.countByStatusIgnoreCase("RESOLVED"));
        payload.put("activeSos", Math.max(activeSos, 0));
        payload.put("pendingRequests", received);
        payload.put("completedRescues", resolved);
        payload.put("availableRescuers", available);
        payload.put("resolvedIncidents", incidents.countByStatusIgnoreCase("RESOLVED"));
        payload.put("teamsDeployed", teams.countByStatusIgnoreCase("DEPLOYED"));
        payload.put("teamsAvailable", available);
        payload.put("activeNodes", nodes.countByStatusIgnoreCase("ONLINE"));
        payload.put("totalNodes", nodes.count());
        payload.put("connectedMeshClients", meshService.connectedClients());
        payload.put("citizens", accounts.countByRole(UserRole.CITIZEN));
        payload.put("responders", accounts.countByRole(UserRole.RESPONDER) + accounts.countByRole(UserRole.ADMIN));
        payload.put("received", received);
        payload.put("assigned", sosAlerts.countByStatus(SosStatus.ASSIGNED));
        payload.put("enRoute", sosAlerts.countByStatus(SosStatus.EN_ROUTE));
        payload.put("inProgress", sosAlerts.countByStatus(SosStatus.IN_PROGRESS));
        payload.put("resolved", resolved);
        payload.put("cancelled", sosAlerts.countByStatus(SosStatus.CANCELLED));
        payload.put("recentIncidents", incidentService.listRecentActive());
        payload.put("recentSosAlerts", sosAlerts.findTop10ByStatusNotInOrderByCreatedAtDesc(closedSosStatuses)
                .stream().map(SosResponse::from).toList());
        payload.put("recentActivity", activity.recent(8));
        return payload;
    }

    /**
     * Map data scoped to the caller: admins see everything, rescuers only their own team and its open
     * assignments, everyone else only their own open requests plus public incident zones.
     */
    @Transactional(readOnly = true)
    public Map<String, Object> mapData() {
        UserAccount user = RequestContext.requireCurrentUser();
        Map<String, Object> payload = new LinkedHashMap<>();
        if (user.getRole() == UserRole.ADMIN) {
            payload.put("sosAlerts", sosAlerts.findByOrderByCreatedAtDesc().stream().map(SosResponse::from).toList());
            payload.put("incidents", incidents.findByOrderByCreatedAtDesc().stream().map(IncidentResponse::from).toList());
            payload.put("teams", teams.findByOrderByNameAsc().stream().map(TeamResponse::from).toList());
            payload.put("nodes", nodes.findByOrderByCreatedAtDesc().stream().map(NodeResponse::from).toList());
            return payload;
        }

        List<SosAlert> visibleAlerts;
        List<TeamResponse> visibleTeams = List.of();
        if (user.getRole() == UserRole.RESPONDER) {
            Long teamId = user.getRescueTeamId();
            if (teamId == null) {
                visibleAlerts = List.of();
            } else {
                List<Long> alertIds = assignments.findByTeamIdOrderByCreatedAtDesc(teamId).stream()
                        .filter(assignment -> !assignment.getStatus().isClosed())
                        .map(RescueAssignment::getSosAlertId)
                        .toList();
                visibleAlerts = sosAlerts.findAllById(alertIds);
                visibleTeams = teams.findById(teamId).map(team -> List.of(TeamResponse.from(team))).orElse(List.of());
            }
        } else {
            visibleAlerts = sosAlerts.findByReporterIdOrderByCreatedAtDesc(user.getId());
        }
        payload.put("sosAlerts", visibleAlerts.stream()
                .filter(alert -> !alert.getStatus().isClosed())
                .map(SosResponse::from)
                .toList());
        payload.put("incidents", incidents.findByOrderByCreatedAtDesc().stream()
                .filter(incident -> !"ARCHIVED".equalsIgnoreCase(incident.getStatus()))
                .map(IncidentResponse::publicView)
                .toList());
        payload.put("teams", visibleTeams);
        payload.put("nodes", List.of());
        return payload;
    }
}
