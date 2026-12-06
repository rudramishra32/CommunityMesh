package org.example.mesh2.sos;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;
import java.time.Instant;

/** One entry in a request's tracking timeline. The note is visible to the requester. */
@Entity
@Table(name = "sos_status_events")
public class SosStatusEvent {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "sos_alert_id", nullable = false)
    private Long sosAlertId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private SosStatus status;

    @Column(length = 500)
    private String note;

    private String actorRole;

    @Column(nullable = false, updatable = false)
    private Instant createdAt;

    protected SosStatusEvent() {}

    public SosStatusEvent(Long sosAlertId, SosStatus status, String note, String actorRole) {
        this.sosAlertId = sosAlertId;
        this.status = status;
        this.note = note;
        this.actorRole = actorRole;
    }

    @PrePersist
    void onCreate() {
        createdAt = Instant.now();
    }

    public Long getId() { return id; }
    public Long getSosAlertId() { return sosAlertId; }
    public SosStatus getStatus() { return status; }
    public String getNote() { return note; }
    public String getActorRole() { return actorRole; }
    public Instant getCreatedAt() { return createdAt; }
}
