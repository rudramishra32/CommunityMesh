package org.example.mesh2.sos;

import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import org.example.mesh2.account.UserAccount;
import org.example.mesh2.common.RequestContext;
import org.example.mesh2.sos.SosDtos.TimelineEntry;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class SosTimelineService {
    private static final int MAX_NOTE = 500;

    private final SosStatusEventRepository events;

    public SosTimelineService(SosStatusEventRepository events) {
        this.events = events;
    }

    @Transactional
    public void record(Long sosAlertId, SosStatus status, String note) {
        UserAccount actor = RequestContext.getCurrentUser();
        String cleaned = note == null || note.isBlank() ? null : note.trim();
        if (cleaned != null && cleaned.length() > MAX_NOTE) {
            cleaned = cleaned.substring(0, MAX_NOTE);
        }
        events.save(new SosStatusEvent(sosAlertId, status, cleaned,
                actor == null ? "SYSTEM" : actor.getRole().name()));
    }

    @Transactional(readOnly = true)
    public List<TimelineEntry> timelineFor(SosAlert alert) {
        return timelines(List.of(alert)).get(alert.getId());
    }

    /** Timelines keyed by alert id. Alerts created before tracking existed get a derived timeline. */
    @Transactional(readOnly = true)
    public Map<Long, List<TimelineEntry>> timelines(Collection<SosAlert> alerts) {
        Map<Long, List<TimelineEntry>> result = new HashMap<>();
        if (alerts.isEmpty()) {
            return result;
        }
        List<Long> ids = alerts.stream().map(SosAlert::getId).toList();
        Map<Long, List<SosStatusEvent>> grouped = events.findBySosAlertIdInOrderByCreatedAtAscIdAsc(ids).stream()
                .collect(Collectors.groupingBy(SosStatusEvent::getSosAlertId));
        for (SosAlert alert : alerts) {
            List<SosStatusEvent> stored = grouped.get(alert.getId());
            if (stored == null || stored.isEmpty()) {
                result.put(alert.getId(), derived(alert));
            } else {
                result.put(alert.getId(), stored.stream().map(this::toEntry).toList());
            }
        }
        return result;
    }

    private TimelineEntry toEntry(SosStatusEvent event) {
        return new TimelineEntry(
                event.getStatus().name(),
                event.getNote(),
                actorLabel(event.getActorRole()),
                event.getCreatedAt() == null ? null : event.getCreatedAt().toString());
    }

    private List<TimelineEntry> derived(SosAlert alert) {
        List<TimelineEntry> list = new ArrayList<>();
        list.add(new TimelineEntry(SosStatus.RECEIVED.name(), null, "Requester",
                alert.getCreatedAt() == null ? null : alert.getCreatedAt().toString()));
        if (alert.getStatus() != SosStatus.RECEIVED) {
            var when = alert.getUpdatedAt() != null ? alert.getUpdatedAt() : alert.getCreatedAt();
            list.add(new TimelineEntry(alert.getStatus().name(), null, "Dispatch",
                    when == null ? null : when.toString()));
        }
        return list;
    }

    private String actorLabel(String role) {
        if ("RESPONDER".equals(role)) return "Rescuer";
        if ("ADMIN".equals(role)) return "Dispatch";
        if ("CITIZEN".equals(role)) return "Requester";
        return "System";
    }
}
