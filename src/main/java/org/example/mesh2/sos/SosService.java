package org.example.mesh2.sos;

import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.example.mesh2.account.UserAccount;
import org.example.mesh2.account.UserRole;
import org.example.mesh2.audit.ActivityLogService;
import org.example.mesh2.common.ApiException;
import org.example.mesh2.common.RequestContext;
import org.example.mesh2.incident.IncidentRepository;
import org.example.mesh2.rescue.RescueAssignmentRepository;
import org.example.mesh2.rescue.RescueTeamRepository;
import org.example.mesh2.sos.SosDtos.AssignedRescuer;
import org.example.mesh2.sos.SosDtos.CreateSosRequest;
import org.example.mesh2.sos.SosDtos.SosResponse;
import org.example.mesh2.sos.SosDtos.SosTrackingResponse;
import org.example.mesh2.sos.SosDtos.TimelineEntry;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class SosService {
    private final SosAlertRepository sosAlerts;
    private final IncidentRepository incidents;
    private final RescueAssignmentRepository assignments;
    private final RescueTeamRepository teams;
    private final SosTimelineService timeline;
    private final ActivityLogService audit;

    public SosService(SosAlertRepository sosAlerts, IncidentRepository incidents,
                      RescueAssignmentRepository assignments, RescueTeamRepository teams,
                      SosTimelineService timeline, ActivityLogService audit) {
        this.sosAlerts = sosAlerts;
        this.incidents = incidents;
        this.assignments = assignments;
        this.teams = teams;
        this.timeline = timeline;
        this.audit = audit;
    }

    @Transactional
    public SosResponse create(CreateSosRequest request) {
        UserAccount reporter = RequestContext.requireCurrentUser();
        validateSeverity(request.severity());
        if ((request.latitude() == null) != (request.longitude() == null)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Latitude and longitude must be provided together.");
        }
        Long incidentId = request.incidentId();
        if (incidentId != null) {
            var incident = incidents.findById(incidentId)
                    .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Linked incident was not found."));
            if ("RESOLVED".equalsIgnoreCase(incident.getStatus()) || "ARCHIVED".equalsIgnoreCase(incident.getStatus())) {
                throw new ApiException(HttpStatus.CONFLICT, "SOS alerts cannot be linked to a closed incident.");
            }
        }

        SosAlert alert = new SosAlert(
                nextPublicCode(),
                reporter.getId(),
                reporter.getFullName(),
                request.category().trim(),
                blankToNull(request.description()),
                request.latitude() != null ? request.latitude() : reporter.getLatitude(),
                request.longitude() != null ? request.longitude() : reporter.getLongitude(),
                blankToNull(request.locationLabel()),
                request.severity()
        );
        alert.setIncidentId(incidentId);
        SosAlert saved = sosAlerts.save(alert);
        if (incidentId != null) {
            incidents.findById(incidentId).ifPresent(incident -> {
                incident.setActiveSosCount(sosAlerts.countByIncidentIdAndStatusNotIn(
                        incident.getId(), List.of(SosStatus.RESOLVED, SosStatus.CANCELLED)));
                incidents.save(incident);
            });
        }
        timeline.record(saved.getId(), SosStatus.RECEIVED, null);
        audit.record("SOS_CREATED", "SOS", saved.getId(),
                saved.getPublicCode() + " (" + saved.getCategory() + ")");
        return SosResponse.from(saved);
    }

    @Transactional(readOnly = true)
    public List<SosResponse> listAll() {
        RequestContext.requireRole(UserRole.ADMIN);
        return sosAlerts.findByOrderByCreatedAtDesc().stream().map(SosResponse::from).toList();
    }

    /** The signed-in user's own requests with full tracking detail. Never returns anyone else's. */
    @Transactional(readOnly = true)
    public List<SosTrackingResponse> listMine() {
        UserAccount user = RequestContext.requireCurrentUser();
        List<SosAlert> alerts = sosAlerts.findByReporterIdOrderByCreatedAtDesc(user.getId());
        Map<Long, List<TimelineEntry>> timelines = timeline.timelines(alerts);
        return alerts.stream().map(alert -> toTracking(alert, timelines.get(alert.getId()))).toList();
    }

    @Transactional(readOnly = true)
    public List<SosResponse> listActive() {
        RequestContext.requireRole(UserRole.ADMIN);
        return sosAlerts.findByStatusNotOrderByCreatedAtDesc(SosStatus.RESOLVED).stream()
                .filter(alert -> alert.getStatus() != SosStatus.CANCELLED)
                .map(SosResponse::from)
                .toList();
    }

    @Transactional(readOnly = true)
    public SosResponse getById(Long id) {
        RequestContext.requireRole(UserRole.ADMIN);
        return SosResponse.from(requireAlert(id));
    }

    /** Admin override for requests that have no active rescue assignment (e.g. closing a false alarm). */
    @Transactional
    public SosResponse updateStatus(Long id, String statusValue) {
        RequestContext.requireRole(UserRole.ADMIN);
        SosStatus status = SosStatus.parse(statusValue);
        if (status == null) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Invalid SOS status.");
        }
        return applyAdminStatus(requireAlert(id), status);
    }

    @Transactional
    public SosResponse advanceStatus(Long id) {
        RequestContext.requireRole(UserRole.ADMIN);
        SosAlert alert = requireAlert(id);
        return applyAdminStatus(alert, alert.getStatus().next());
    }

    /** Lets the person who raised a request withdraw it before rescue work has started. */
    @Transactional
    public SosTrackingResponse cancelMine(Long id) {
        UserAccount user = RequestContext.requireCurrentUser();
        SosAlert alert = sosAlerts.findById(id)
                .filter(found -> found.getReporterId().equals(user.getId()))
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "SOS alert not found."));
        SosStatus current = alert.getStatus();
        if (current.isClosed()) {
            throw new ApiException(HttpStatus.CONFLICT, "This request is already closed.");
        }
        if (current == SosStatus.IN_PROGRESS) {
            throw new ApiException(HttpStatus.CONFLICT,
                    "Rescue is already in progress. Contact your rescuer or an administrator to close this request.");
        }
        assignments.findFirstBySosAlertIdOrderByCreatedAtDesc(id)
                .filter(assignment -> !assignment.getStatus().isClosed())
                .ifPresent(assignment -> {
                    assignment.setStatus(SosStatus.CANCELLED);
                    assignments.save(assignment);
                    teams.findById(assignment.getTeamId()).ifPresent(team -> {
                        if ("DEPLOYED".equalsIgnoreCase(team.getStatus())) {
                            team.setStatus("AVAILABLE");
                            teams.save(team);
                        }
                    });
                });
        alert.setStatus(SosStatus.CANCELLED);
        sosAlerts.save(alert);
        timeline.record(id, SosStatus.CANCELLED, "Cancelled by the requester.");
        audit.record("SOS_CANCELLED", "SOS", id, alert.getPublicCode() + " cancelled by requester");
        return toTracking(alert, timeline.timelineFor(alert));
    }

    private SosResponse applyAdminStatus(SosAlert alert, SosStatus target) {
        SosStatus current = alert.getStatus();
        if (target == current) {
            return SosResponse.from(alert);
        }
        if (current.isClosed()) {
            throw new ApiException(HttpStatus.CONFLICT, "This request is already closed.");
        }
        boolean hasOpenAssignment = assignments.findFirstBySosAlertIdOrderByCreatedAtDesc(alert.getId())
                .filter(assignment -> !assignment.getStatus().isClosed())
                .isPresent();
        if (hasOpenAssignment) {
            throw new ApiException(HttpStatus.CONFLICT,
                    "This request has an assigned rescue team. Update the assignment status instead.");
        }
        if (target != SosStatus.CANCELLED && target != SosStatus.RESOLVED) {
            throw new ApiException(HttpStatus.CONFLICT, "Assign a rescue team to move this request forward.");
        }
        alert.setStatus(target);
        SosAlert saved = sosAlerts.save(alert);
        timeline.record(saved.getId(), target, null);
        audit.record("STATUS_CHANGED", "SOS", saved.getId(), saved.getPublicCode() + " set to " + target.name());
        return SosResponse.from(saved);
    }

    private SosTrackingResponse toTracking(SosAlert alert, List<TimelineEntry> entries) {
        SosStatus status = alert.getStatus();
        AssignedRescuer rescuer = null;
        boolean assigned = alert.getAssignedTeamId() != null
                && status != SosStatus.RECEIVED && status != SosStatus.CANCELLED;
        if (assigned) {
            rescuer = teams.findById(alert.getAssignedTeamId())
                    .map(team -> new AssignedRescuer(team.getName(), team.getSpecialty()))
                    .orElse(new AssignedRescuer(alert.getAssignedTeamName(), null));
        }
        boolean cancellable = status == SosStatus.RECEIVED || status == SosStatus.ASSIGNED
                || status == SosStatus.EN_ROUTE;
        return new SosTrackingResponse(
                alert.getId(),
                alert.getPublicCode(),
                alert.getCategory(),
                alert.getDescription(),
                alert.getLocationLabel(),
                alert.getLatitude(),
                alert.getLongitude(),
                status.name(),
                alert.getSeverity(),
                alert.getIncidentId(),
                rescuer,
                entries,
                cancellable,
                alert.getCreatedAt() == null ? null : alert.getCreatedAt().toString(),
                alert.getUpdatedAt() == null ? null : alert.getUpdatedAt().toString(),
                alert.getResolvedAt() == null ? null : alert.getResolvedAt().toString());
    }

    private SosAlert requireAlert(Long id) {
        return sosAlerts.findById(id)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "SOS alert not found."));
    }

    private String nextPublicCode() {
        return "CM-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase(Locale.ROOT);
    }

    private void validateSeverity(String severityValue) {
        if (severityValue == null || severityValue.isBlank()) return;
        String severity = severityValue.trim().toUpperCase(Locale.ROOT);
        if (!List.of("CRITICAL", "HIGH", "MEDIUM", "LOW").contains(severity)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Invalid SOS severity.");
        }
    }

    private String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }
}
