package org.example.mesh2.admin;

import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;
import java.util.stream.Collectors;
import org.example.mesh2.account.UserAccount;
import org.example.mesh2.account.UserAccountRepository;
import org.example.mesh2.account.UserRole;
import org.example.mesh2.admin.AdminDtos.AdminUserResponse;
import org.example.mesh2.admin.AdminDtos.ChangeRoleRequest;
import org.example.mesh2.audit.ActivityLogService;
import org.example.mesh2.audit.ActivityLogService.ActivityEntry;
import org.example.mesh2.auth.AuthSessionRepository;
import org.example.mesh2.common.ApiException;
import org.example.mesh2.common.RequestContext;
import org.example.mesh2.rescue.RescueAssignment;
import org.example.mesh2.rescue.RescueAssignmentRepository;
import org.example.mesh2.rescue.RescueTeam;
import org.example.mesh2.rescue.RescueTeamRepository;
import org.example.mesh2.sos.SosAlert;
import org.example.mesh2.sos.SosAlertRepository;
import org.example.mesh2.sos.SosStatus;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AdminService {
    private final UserAccountRepository accounts;
    private final RescueTeamRepository teams;
    private final RescueAssignmentRepository assignments;
    private final AuthSessionRepository sessions;
    private final SosAlertRepository sosAlerts;
    private final ActivityLogService audit;

    public AdminService(UserAccountRepository accounts, RescueTeamRepository teams,
                        RescueAssignmentRepository assignments, AuthSessionRepository sessions,
                        SosAlertRepository sosAlerts, ActivityLogService audit) {
        this.accounts = accounts;
        this.teams = teams;
        this.assignments = assignments;
        this.sessions = sessions;
        this.sosAlerts = sosAlerts;
        this.audit = audit;
    }

    @Transactional(readOnly = true)
    public List<AdminUserResponse> listUsers(String roleFilter) {
        RequestContext.requireRole(UserRole.ADMIN);
        Map<Long, String> teamNames = teams.findAll().stream()
                .collect(Collectors.toMap(RescueTeam::getId, RescueTeam::getName));
        UserRole filter = parseRole(roleFilter, false);
        return accounts.findAll(Sort.by(Sort.Direction.DESC, "createdAt")).stream()
                .filter(user -> filter == null || user.getRole() == filter)
                .map(user -> toResponse(user, teamNames))
                .toList();
    }

    @Transactional
    public AdminUserResponse changeRole(Long id, ChangeRoleRequest request) {
        UserAccount admin = RequestContext.requireRole(UserRole.ADMIN);
        UserAccount target = requireUser(id);
        UserRole newRole = parseRole(request.role(), true);
        UserRole oldRole = target.getRole();
        if (newRole == oldRole && newRole != UserRole.RESPONDER) {
            return toResponse(target, teamNames());
        }
        if (target.getId().equals(admin.getId()) && newRole != UserRole.ADMIN) {
            throw new ApiException(HttpStatus.CONFLICT, "You cannot remove your own administrator access.");
        }
        if (oldRole == UserRole.ADMIN && newRole != UserRole.ADMIN && activeAdminCount() <= 1) {
            throw new ApiException(HttpStatus.CONFLICT, "At least one active administrator is required.");
        }
        if (oldRole == UserRole.RESPONDER && newRole != UserRole.RESPONDER) {
            requireNoOpenAssignments(target.getRescueTeamId());
            target.setRescueTeamId(null);
        }

        target.setUserType(userTypeLabel(newRole));
        target.setRole(newRole);
        if (newRole == UserRole.RESPONDER) {
            RescueTeam team;
            if (request.teamId() != null) {
                team = teams.findById(request.teamId())
                        .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Rescue team not found."));
            } else if (target.getRescueTeamId() != null) {
                team = teams.findById(target.getRescueTeamId()).orElseGet(() -> createIndividualTeam(target));
            } else {
                team = createIndividualTeam(target);
            }
            target.setRescueTeamId(team.getId());
        }
        accounts.save(target);
        audit.record("ROLE_CHANGED", "USER", target.getId(),
                target.getFullName() + ": " + oldRole.name() + " -> " + newRole.name());
        return toResponse(target, teamNames());
    }

    @Transactional
    public AdminUserResponse linkTeam(Long id, Long teamId) {
        RequestContext.requireRole(UserRole.ADMIN);
        UserAccount target = requireUser(id);
        if (target.getRole() != UserRole.RESPONDER) {
            throw new ApiException(HttpStatus.CONFLICT, "Only rescuer accounts can be linked to a rescue team.");
        }
        if (teamId == null) {
            requireNoOpenAssignments(target.getRescueTeamId());
            target.setRescueTeamId(null);
            audit.record("TEAM_UNLINKED", "USER", target.getId(), target.getFullName() + " unlinked from team");
        } else {
            RescueTeam team = teams.findById(teamId)
                    .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Rescue team not found."));
            if (target.getRescueTeamId() != null && !target.getRescueTeamId().equals(teamId)) {
                requireNoOpenAssignments(target.getRescueTeamId());
            }
            target.setRescueTeamId(team.getId());
            audit.record("TEAM_LINKED", "USER", target.getId(), target.getFullName() + " linked to " + team.getName());
        }
        accounts.save(target);
        return toResponse(target, teamNames());
    }

    @Transactional
    public AdminUserResponse setEnabled(Long id, boolean enabled) {
        UserAccount admin = RequestContext.requireRole(UserRole.ADMIN);
        UserAccount target = requireUser(id);
        if (!enabled) {
            if (target.getId().equals(admin.getId())) {
                throw new ApiException(HttpStatus.CONFLICT, "You cannot disable your own account.");
            }
            if (target.getRole() == UserRole.ADMIN && target.isEnabled() && activeAdminCount() <= 1) {
                throw new ApiException(HttpStatus.CONFLICT, "At least one active administrator is required.");
            }
        }
        target.setEnabled(enabled);
        accounts.save(target);
        if (!enabled) {
            sessions.deleteByUserId(target.getId());
        }
        audit.record(enabled ? "USER_ENABLED" : "USER_DISABLED", "USER", target.getId(), target.getFullName());
        return toResponse(target, teamNames());
    }

    @Transactional(readOnly = true)
    public List<ActivityEntry> activity(int limit) {
        RequestContext.requireRole(UserRole.ADMIN);
        return audit.recent(limit);
    }

    @Transactional(readOnly = true)
    public Map<String, Object> reports() {
        RequestContext.requireRole(UserRole.ADMIN);
        List<SosAlert> alerts = sosAlerts.findAll();
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("totalRequests", alerts.size());

        Map<String, Long> byStatus = new LinkedHashMap<>();
        for (SosStatus status : SosStatus.values()) {
            byStatus.put(status.name(), alerts.stream().filter(alert -> alert.getStatus() == status).count());
        }
        payload.put("byStatus", byStatus);
        payload.put("byCategory", alerts.stream().collect(
                Collectors.groupingBy(SosAlert::getCategory, TreeMap::new, Collectors.counting())));
        payload.put("bySeverity", alerts.stream().collect(
                Collectors.groupingBy(SosAlert::getSeverity, TreeMap::new, Collectors.counting())));

        double totalMinutes = 0;
        long resolved = 0;
        for (SosAlert alert : alerts) {
            if (alert.getStatus() == SosStatus.RESOLVED && alert.getCreatedAt() != null && alert.getResolvedAt() != null) {
                totalMinutes += Duration.between(alert.getCreatedAt(), alert.getResolvedAt()).toMinutes();
                resolved++;
            }
        }
        payload.put("averageResolutionMinutes", resolved == 0 ? null : totalMinutes / resolved);

        List<RescueAssignment> allAssignments = assignments.findAll();
        payload.put("teams", teams.findByOrderByNameAsc().stream().map(team -> {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("name", team.getName());
            row.put("specialty", team.getSpecialty());
            row.put("status", team.getStatus());
            row.put("completed", allAssignments.stream()
                    .filter(a -> team.getId().equals(a.getTeamId()) && a.getStatus() == SosStatus.RESOLVED).count());
            row.put("active", allAssignments.stream()
                    .filter(a -> team.getId().equals(a.getTeamId()) && !a.getStatus().isClosed()).count());
            return row;
        }).toList());

        Map<String, Long> usersByRole = new LinkedHashMap<>();
        for (UserRole role : UserRole.values()) {
            usersByRole.put(role.name(), accounts.countByRole(role));
        }
        payload.put("usersByRole", usersByRole);
        return payload;
    }

    private RescueTeam createIndividualTeam(UserAccount user) {
        String base = user.getFullName() + " (Individual)";
        String name = teams.findByNameIgnoreCase(base).isPresent() ? base + " #" + user.getId() : base;
        return teams.save(new RescueTeam(name, "Individual rescuer", user.getLatitude(), user.getLongitude(), 1));
    }

    private void requireNoOpenAssignments(Long teamId) {
        if (teamId == null) {
            return;
        }
        boolean open = assignments.findByTeamIdOrderByCreatedAtDesc(teamId).stream()
                .anyMatch(assignment -> !assignment.getStatus().isClosed());
        if (open) {
            throw new ApiException(HttpStatus.CONFLICT,
                    "This rescuer's team has an active assignment. Reassign or close it first.");
        }
    }

    private long activeAdminCount() {
        return accounts.findByRole(UserRole.ADMIN).stream().filter(UserAccount::isEnabled).count();
    }

    private UserAccount requireUser(Long id) {
        return accounts.findById(id).orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "User not found."));
    }

    private Map<Long, String> teamNames() {
        return teams.findAll().stream().collect(Collectors.toMap(RescueTeam::getId, RescueTeam::getName));
    }

    private UserRole parseRole(String value, boolean required) {
        if (value == null || value.isBlank()) {
            if (required) {
                throw new ApiException(HttpStatus.BAD_REQUEST, "Role is required.");
            }
            return null;
        }
        try {
            return UserRole.valueOf(value.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException ex) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Role must be CITIZEN, RESPONDER or ADMIN.");
        }
    }

    private String userTypeLabel(UserRole role) {
        return switch (role) {
            case CITIZEN -> "Citizen";
            case RESPONDER -> "Responder";
            case ADMIN -> "Admin";
        };
    }

    private AdminUserResponse toResponse(UserAccount user, Map<Long, String> teamNames) {
        return new AdminUserResponse(
                user.getId(),
                user.getFirstName(),
                user.getLastName(),
                user.getEmail(),
                user.getPhone(),
                user.getRole().name(),
                user.isEnabled(),
                user.getRescueTeamId(),
                user.getRescueTeamId() == null ? null : teamNames.get(user.getRescueTeamId()),
                user.getLastSeenAt() == null ? null : user.getLastSeenAt().toString(),
                user.getCreatedAt() == null ? null : user.getCreatedAt().toString());
    }
}
