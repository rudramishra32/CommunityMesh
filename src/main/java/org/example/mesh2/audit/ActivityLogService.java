package org.example.mesh2.audit;

import java.util.List;
import org.example.mesh2.account.UserAccount;
import org.example.mesh2.common.RequestContext;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Records who did what. Never put coordinates, phone numbers or tokens in {@code details}. */
@Service
public class ActivityLogService {
    private static final int MAX_DETAILS = 500;

    private final ActivityLogRepository logs;

    public ActivityLogService(ActivityLogRepository logs) {
        this.logs = logs;
    }

    public record ActivityEntry(
            Long id,
            String actorName,
            String actorRole,
            String action,
            String targetType,
            Long targetId,
            String details,
            String createdAt
    ) {}

    @Transactional
    public void record(String action, String targetType, Long targetId, String details) {
        UserAccount actor = RequestContext.getCurrentUser();
        String trimmed = details == null ? null
                : details.length() > MAX_DETAILS ? details.substring(0, MAX_DETAILS) : details;
        logs.save(new ActivityLog(
                actor == null ? null : actor.getId(),
                actor == null ? "System" : actor.getFullName(),
                actor == null ? "SYSTEM" : actor.getRole().name(),
                action,
                targetType,
                targetId,
                trimmed));
    }

    @Transactional(readOnly = true)
    public List<ActivityEntry> recent(int limit) {
        int bounded = Math.max(1, Math.min(limit, 100));
        return logs.findTop100ByOrderByCreatedAtDescIdDesc().stream()
                .limit(bounded)
                .map(log -> new ActivityEntry(
                        log.getId(),
                        log.getActorName(),
                        log.getActorRole(),
                        log.getActionType(),
                        log.getTargetType(),
                        log.getTargetId(),
                        log.getDetails(),
                        log.getCreatedAt() == null ? null : log.getCreatedAt().toString()))
                .toList();
    }
}
