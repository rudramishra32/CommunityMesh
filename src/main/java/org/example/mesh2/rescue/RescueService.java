package org.example.mesh2.rescue;

import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.stream.Collectors;
import org.example.mesh2.account.UserAccount;
import org.example.mesh2.account.UserAccountRepository;
import org.example.mesh2.account.UserRole;
import org.example.mesh2.audit.ActivityLogService;
import org.example.mesh2.common.ApiException;
import org.example.mesh2.common.RequestContext;
import org.example.mesh2.incident.IncidentRepository;
import org.example.mesh2.rescue.RescueDtos.AssignRequest;
import org.example.mesh2.rescue.RescueDtos.AssignmentResponse;
import org.example.mesh2.rescue.RescueDtos.CreateTeamRequest;
import org.example.mesh2.rescue.RescueDtos.ReassignRequest;
import org.example.mesh2.rescue.RescueDtos.RescuerProfileResponse;
import org.example.mesh2.rescue.RescueDtos.RescuerRequestResponse;
import org.example.mesh2.rescue.RescueDtos.RescuerStatusRequest;
import org.example.mesh2.rescue.RescueDtos.TeamResponse;
import org.example.mesh2.sos.SosAlert;
import org.example.mesh2.sos.SosAlertRepository;
import org.example.mesh2.sos.SosDtos.TimelineEntry;
import org.example.mesh2.sos.SosStatus;
import org.example.mesh2.sos.SosTimelineService;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class RescueService {
    private final RescueTeamRepository teams;
    private final RescueAssignmentRepository assignments;
    private final SosAlertRepository sosAlerts;
    private final IncidentRepository incidents;
    private final UserAccountRepository accounts;
    private final SosTimelineService timeline;
    private final ActivityLogService audit;

    public RescueService(RescueTeamRepository teams, RescueAssignmentRepository assignments,
                         SosAlertRepository sosAlerts, IncidentRepository incidents,
                         UserAccountRepository accounts, SosTimelineService timeline,
                         ActivityLogService audit) {
        this.teams = teams;
        this.assignments = assignments;
        this.sosAlerts = sosAlerts;
        this.incidents = incidents;
        this.accounts = accounts;
        this.timeline = timeline;
        this.audit = audit;
    }

    /* ------------------------------ admin operations ------------------------------ */

    @Transactional
    public TeamResponse createTeam(CreateTeamRequest request) {
        RequestContext.requireRole(UserRole.ADMIN);
        if ((request.latitude() == null) != (request.longitude() == null)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Latitude and longitude must be provided together.");
        }
        if (teams.findByNameIgnoreCase(request.name().trim()).isPresent()) {
            throw new ApiException(HttpStatus.CONFLICT, "A team with this name already exists.");
        }
        RescueTeam team = teams.save(new RescueTeam(
                request.name().trim(),
                request.specialty().trim(),
                request.latitude(),
                request.longitude(),
                request.memberCount() == null ? 4 : request.memberCount()
        ));
        audit.record("TEAM_REGISTERED", "TEAM", team.getId(), team.getName());
        return TeamResponse.from(team);
    }

    @Transactional(readOnly = true)
    public List<TeamResponse> listTeams() {
        RequestContext.requireRole(UserRole.ADMIN);
        return teams.findByOrderByNameAsc().stream().map(TeamResponse::from).toList();
    }

    @Transactional
    public AssignmentResponse assign(AssignRequest request) {
        RequestContext.requireRole(UserRole.ADMIN);
        SosAlert alert = sosAlerts.findById(request.sosAlertId())
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "SOS alert not found."));
        RescueTeam team = teams.findById(request.teamId())
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Rescue team not found."));
        if (alert.getStatus().isClosed()) {
            throw new ApiException(HttpStatus.CONFLICT, "Closed SOS alerts cannot be assigned.");
        }
        boolean activeAssignmentExists = assignments.findFirstBySosAlertIdOrderByCreatedAtDesc(alert.getId())
                .filter(existing -> !existing.getStatus().isClosed())
                .isPresent();
        if (activeAssignmentExists) {
            throw new ApiException(HttpStatus.CONFLICT, "This SOS alert already has an active rescue assignment.");
        }
        requireTeamFree(team);

        alert.setAssignedTeamId(team.getId());
        alert.setAssignedTeamName(team.getName());
        alert.setStatus(SosStatus.ASSIGNED);
        sosAlerts.save(alert);

        team.setStatus("DEPLOYED");
        teams.save(team);

        if (alert.getIncidentId() != null) {
            incidents.findById(alert.getIncidentId()).ifPresent(incident -> {
                incident.setResponseTeamCount(incident.getResponseTeamCount() + 1);
                incidents.save(incident);
            });
        }

        RescueAssignment assignment = assignments.save(new RescueAssignment(
                alert.getId(),
                alert.getPublicCode(),
                team.getId(),
                team.getName(),
                alert.getCategory(),
                blankToNull(request.notes()),
                SosStatus.ASSIGNED
        ));
        timeline.record(alert.getId(), SosStatus.ASSIGNED, null);
        audit.record("ASSIGNED", "SOS", alert.getId(), alert.getPublicCode() + " assigned to " + team.getName());
        return toAssignmentResponse(assignment, alert.getSeverity());
    }

    @Transactional
    public AssignmentResponse reassign(Long assignmentId, ReassignRequest request) {
        RequestContext.requireRole(UserRole.ADMIN);
        RescueAssignment assignment = assignments.findById(assignmentId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Assignment not found."));
        if (assignment.getStatus().isClosed()) {
            throw new ApiException(HttpStatus.CONFLICT, "Closed assignments cannot be reassigned.");
        }
        RescueTeam newTeam = teams.findById(request.teamId())
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Rescue team not found."));
        if (newTeam.getId().equals(assignment.getTeamId())) {
            throw new ApiException(HttpStatus.CONFLICT, "This request is already assigned to that team.");
        }
        requireTeamFree(newTeam);
        SosAlert alert = sosAlerts.findById(assignment.getSosAlertId())
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "SOS alert not found."));

        String previousTeam = assignment.getTeamName();
        teams.findById(assignment.getTeamId()).ifPresent(oldTeam -> {
            oldTeam.setStatus("AVAILABLE");
            teams.save(oldTeam);
        });
        newTeam.setStatus("DEPLOYED");
        teams.save(newTeam);

        assignment.setTeamId(newTeam.getId());
        assignment.setTeamName(newTeam.getName());
        assignment.setStatus(SosStatus.ASSIGNED);
        if (request.notes() != null && !request.notes().isBlank()) {
            assignment.setNotes(request.notes().trim());
        }
        assignments.save(assignment);

        alert.setAssignedTeamId(newTeam.getId());
        alert.setAssignedTeamName(newTeam.getName());
        alert.setStatus(SosStatus.ASSIGNED);
        sosAlerts.save(alert);

        timeline.record(alert.getId(), SosStatus.ASSIGNED, "A different rescue team has been assigned.");
        audit.record("REASSIGNED", "SOS", alert.getId(),
                alert.getPublicCode() + ": " + previousTeam + " -> " + newTeam.getName());
        return toAssignmentResponse(assignment, alert.getSeverity());
    }

    @Transactional(readOnly = true)
    public List<AssignmentResponse> listAssignments() {
        RequestContext.requireRole(UserRole.ADMIN);
        return assignments.findByOrderByCreatedAtDesc().stream()
                .map(assignment -> toAssignmentResponse(assignment, severityOf(assignment)))
                .toList();
    }

    /** Admin override: may skip forward steps or cancel, but never reverses a closed or finished step. */
    @Transactional
    public AssignmentResponse updateAssignmentStatus(Long id, String statusValue, String note) {
        RequestContext.requireRole(UserRole.ADMIN);
        RescueAssignment assignment = assignments.findById(id)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Assignment not found."));
        SosStatus status = SosStatus.parse(statusValue);
        if (status == null) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Invalid assignment status.");
        }
        SosStatus current = assignment.getStatus();
        if (status == current) {
            return toAssignmentResponse(assignment, severityOf(assignment));
        }
        if (current.isClosed()) {
            throw new ApiException(HttpStatus.CONFLICT, "This assignment is already closed.");
        }
        boolean allowed = status == SosStatus.CANCELLED || status.stage() > current.stage();
        if (!allowed) {
            throw new ApiException(HttpStatus.CONFLICT, "Assignment status cannot move backwards.");
        }
        applyAssignmentStatus(assignment, status, note);
        return toAssignmentResponse(assignment, severityOf(assignment));
    }

    @Transactional
    public AssignmentResponse advanceAssignment(Long id) {
        RequestContext.requireRole(UserRole.ADMIN);
        RescueAssignment assignment = assignments.findById(id)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Assignment not found."));
        return updateAssignmentStatus(id, assignment.getStatus().next().name(), null);
    }

    /* ----------------------------- rescuer operations ----------------------------- */

    @Transactional(readOnly = true)
    public RescuerProfileResponse rescuerProfile() {
        UserAccount user = RequestContext.requireRole(UserRole.RESPONDER);
        RescueTeam team = teamOf(user);
        long active = 0;
        long completed = 0;
        long cancelled = 0;
        double totalMinutes = 0;
        if (team != null) {
            for (RescueAssignment assignment : assignments.findByTeamIdOrderByCreatedAtDesc(team.getId())) {
                SosStatus status = assignment.getStatus();
                if (status == SosStatus.RESOLVED) {
                    completed++;
                    if (assignment.getCreatedAt() != null && assignment.getUpdatedAt() != null) {
                        totalMinutes += Duration.between(assignment.getCreatedAt(), assignment.getUpdatedAt()).toMinutes();
                    }
                } else if (status == SosStatus.CANCELLED) {
                    cancelled++;
                } else {
                    active++;
                }
            }
        }
        Double average = completed == 0 ? null : totalMinutes / completed;
        return new RescuerProfileResponse(user.getFullName(), team == null ? null : TeamResponse.from(team),
                active, completed, cancelled, average);
    }

    @Transactional(readOnly = true)
    public List<RescuerRequestResponse> rescuerAssignments() {
        UserAccount user = RequestContext.requireRole(UserRole.RESPONDER);
        if (user.getRescueTeamId() == null) {
            return List.of();
        }
        List<RescueAssignment> mine = assignments.findByTeamIdOrderByCreatedAtDesc(user.getRescueTeamId());
        List<Long> alertIds = mine.stream().map(RescueAssignment::getSosAlertId).toList();
        Map<Long, SosAlert> alerts = sosAlerts.findAllById(alertIds).stream()
                .collect(Collectors.toMap(SosAlert::getId, alert -> alert));
        Map<Long, List<TimelineEntry>> timelines = timeline.timelines(alerts.values());
        return mine.stream()
                .map(assignment -> toRescuerView(assignment, alerts.get(assignment.getSosAlertId()),
                        timelines.get(assignment.getSosAlertId())))
                .filter(Objects::nonNull)
                .toList();
    }

    @Transactional
    public RescuerRequestResponse rescuerUpdate(Long assignmentId, RescuerStatusRequest request) {
        UserAccount user = RequestContext.requireRole(UserRole.RESPONDER);
        RescueAssignment assignment = assignments.findById(assignmentId)
                .filter(found -> user.getRescueTeamId() != null && user.getRescueTeamId().equals(found.getTeamId()))
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Assignment not found."));
        boolean hasStatus = request.status() != null && !request.status().isBlank();
        boolean hasNote = request.note() != null && !request.note().isBlank();
        boolean hasLocation = request.latitude() != null || request.longitude() != null;
        if ((request.latitude() == null) != (request.longitude() == null)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Latitude and longitude must be provided together.");
        }
        if (!hasStatus && !hasNote && !hasLocation) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Provide a status, a note, or a location update.");
        }
        SosStatus current = assignment.getStatus();
        if (current.isClosed()) {
            throw new ApiException(HttpStatus.CONFLICT, "This request is already closed.");
        }

        if (hasStatus) {
            SosStatus target = SosStatus.parse(request.status());
            if (target == null) {
                throw new ApiException(HttpStatus.BAD_REQUEST, "Invalid assignment status.");
            }
            if (target != current.next()) {
                throw new ApiException(HttpStatus.CONFLICT,
                        "You can only move this request to its next step: " + current.next().label() + ".");
            }
            applyAssignmentStatus(assignment, target, request.note());
        } else if (hasNote) {
            timeline.record(assignment.getSosAlertId(), current, request.note());
            audit.record("NOTE_ADDED", "SOS", assignment.getSosAlertId(), assignment.getSosPublicCode() + " progress note");
        }
        if (hasLocation) {
            teams.findById(assignment.getTeamId()).ifPresent(team -> {
                team.setLatitude(request.latitude());
                team.setLongitude(request.longitude());
                teams.save(team);
            });
        }
        SosAlert alert = sosAlerts.findById(assignment.getSosAlertId()).orElse(null);
        return toRescuerView(assignment, alert, alert == null ? null : timeline.timelineFor(alert));
    }

    @Transactional
    public TeamResponse rescuerSetAvailability(String statusValue) {
        UserAccount user = RequestContext.requireRole(UserRole.RESPONDER);
        RescueTeam team = teamOf(user);
        if (team == null) {
            throw new ApiException(HttpStatus.CONFLICT,
                    "Your account is not linked to a rescue team yet. Ask an administrator.");
        }
        String status = statusValue == null ? "" : statusValue.trim().toUpperCase(java.util.Locale.ROOT);
        if (!status.equals("AVAILABLE") && !status.equals("OFFLINE")) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Availability must be AVAILABLE or OFFLINE.");
        }
        if ("DEPLOYED".equalsIgnoreCase(team.getStatus())) {
            throw new ApiException(HttpStatus.CONFLICT,
                    "You have an active assignment. Complete it before changing availability.");
        }
        team.setStatus(status);
        teams.save(team);
        audit.record("AVAILABILITY_CHANGED", "TEAM", team.getId(), team.getName() + " is now " + status);
        return TeamResponse.from(team);
    }

    @Transactional
    public TeamResponse rescuerSetLocation(Double latitude, Double longitude) {
        UserAccount user = RequestContext.requireRole(UserRole.RESPONDER);
        RescueTeam team = teamOf(user);
        if (team == null) {
            throw new ApiException(HttpStatus.CONFLICT,
                    "Your account is not linked to a rescue team yet. Ask an administrator.");
        }
        team.setLatitude(latitude);
        team.setLongitude(longitude);
        return TeamResponse.from(teams.save(team));
    }

    /* -------------------------------- internals -------------------------------- */

    private void requireTeamFree(RescueTeam team) {
        if ("DEPLOYED".equalsIgnoreCase(team.getStatus())) {
            throw new ApiException(HttpStatus.CONFLICT, "This rescue team is already deployed.");
        }
        if ("OFFLINE".equalsIgnoreCase(team.getStatus())) {
            throw new ApiException(HttpStatus.CONFLICT, "This rescue team is offline.");
        }
    }

    /** Single place that changes an assignment's status, keeping alert, team, timeline and audit in sync. */
    private void applyAssignmentStatus(RescueAssignment assignment, SosStatus status, String note) {
        assignment.setStatus(status);
        assignments.save(assignment);

        sosAlerts.findById(assignment.getSosAlertId()).ifPresent(alert -> {
            alert.setStatus(status);
            sosAlerts.save(alert);
        });
        teams.findById(assignment.getTeamId()).ifPresent(team -> {
            team.setStatus(status.isClosed() ? "AVAILABLE" : "DEPLOYED");
            teams.save(team);
        });
        timeline.record(assignment.getSosAlertId(), status, note);
        audit.record("STATUS_CHANGED", "SOS", assignment.getSosAlertId(),
                assignment.getSosPublicCode() + " set to " + status.name());
    }

    private RescueTeam teamOf(UserAccount user) {
        return user.getRescueTeamId() == null ? null : teams.findById(user.getRescueTeamId()).orElse(null);
    }

    private String severityOf(RescueAssignment assignment) {
        return sosAlerts.findById(assignment.getSosAlertId()).map(SosAlert::getSeverity).orElse("HIGH");
    }

    private RescuerRequestResponse toRescuerView(RescueAssignment assignment, SosAlert alert,
                                                 List<TimelineEntry> entries) {
        if (alert == null) {
            return null;
        }
        boolean open = !assignment.getStatus().isClosed();
        UserAccount requester = open ? accounts.findById(alert.getReporterId()).orElse(null) : null;
        return new RescuerRequestResponse(
                assignment.getId(),
                alert.getId(),
                alert.getPublicCode(),
                alert.getCategory(),
                alert.getSeverity(),
                alert.getDescription(),
                alert.getLocationLabel(),
                open ? alert.getLatitude() : null,
                open ? alert.getLongitude() : null,
                alert.getReporterName(),
                requester == null ? null : requester.getPhone(),
                requester == null ? null : requester.getEmergencyContactName(),
                requester == null ? null : requester.getEmergencyContactPhone(),
                assignment.getStatus().name(),
                assignment.getNotes(),
                open,
                entries,
                assignment.getCreatedAt() == null ? null : assignment.getCreatedAt().toString(),
                assignment.getUpdatedAt() == null ? null : assignment.getUpdatedAt().toString());
    }

    private AssignmentResponse toAssignmentResponse(RescueAssignment assignment, String severity) {
        return new AssignmentResponse(
                assignment.getId(),
                assignment.getSosAlertId(),
                assignment.getSosPublicCode(),
                assignment.getTeamId(),
                assignment.getTeamName(),
                assignment.getCategory(),
                assignment.getNotes(),
                assignment.getStatus().name(),
                severity,
                assignment.getCreatedAt() == null ? null : assignment.getCreatedAt().toString(),
                assignment.getUpdatedAt() == null ? null : assignment.getUpdatedAt().toString()
        );
    }

    private String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }
}
