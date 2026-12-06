package org.example.mesh2.sos;

public enum SosStatus {
    RECEIVED,
    ASSIGNED,
    EN_ROUTE,
    IN_PROGRESS,
    RESOLVED,
    CANCELLED;

    public SosStatus next() {
        return switch (this) {
            case RECEIVED -> ASSIGNED;
            case ASSIGNED -> EN_ROUTE;
            case EN_ROUTE -> IN_PROGRESS;
            case IN_PROGRESS -> RESOLVED;
            case RESOLVED, CANCELLED -> this;
        };
    }

    public boolean isClosed() {
        return this == RESOLVED || this == CANCELLED;
    }

    /** Position in the forward workflow; cancelled sits outside it. */
    public int stage() {
        return switch (this) {
            case RECEIVED -> 0;
            case ASSIGNED -> 1;
            case EN_ROUTE -> 2;
            case IN_PROGRESS -> 3;
            case RESOLVED -> 4;
            case CANCELLED -> -1;
        };
    }

    public String label() {
        return switch (this) {
            case RECEIVED -> "Submitted";
            case ASSIGNED -> "Assigned";
            case EN_ROUTE -> "Rescuer En Route";
            case IN_PROGRESS -> "Rescue in Progress";
            case RESOLVED -> "Completed";
            case CANCELLED -> "Cancelled";
        };
    }

    /** Parses user input such as "en route" or "IN_PROGRESS"; returns null when unknown. */
    public static SosStatus parse(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        try {
            return valueOf(value.trim().toUpperCase(java.util.Locale.ROOT).replace(' ', '_').replace('-', '_'));
        } catch (IllegalArgumentException ex) {
            return null;
        }
    }
}
