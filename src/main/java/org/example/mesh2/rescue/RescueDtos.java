package org.example.mesh2.rescue;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Size;
import java.util.List;
import org.example.mesh2.sos.SosDtos.TimelineEntry;

public final class RescueDtos {
    private RescueDtos() {}

    public record CreateTeamRequest(
            @NotBlank(message = "Team name is required.") @Size(max = 120, message = "Team name must be 120 characters or fewer.") String name,
            @NotBlank(message = "Specialty is required.") @Size(max = 120, message = "Specialty must be 120 characters or fewer.") String specialty,
            @DecimalMin(value = "-90.0", message = "Latitude must be between -90 and 90.")
            @DecimalMax(value = "90.0", message = "Latitude must be between -90 and 90.") Double latitude,
            @DecimalMin(value = "-180.0", message = "Longitude must be between -180 and 180.")
            @DecimalMax(value = "180.0", message = "Longitude must be between -180 and 180.") Double longitude,
            @Min(value = 1, message = "Team size must be at least one.")
            @Max(value = 100, message = "Team size cannot exceed 100.") Integer memberCount
    ) {}

    public record AssignRequest(
            @NotNull(message = "SOS alert id is required.") Long sosAlertId,
            @NotNull(message = "Team id is required.") Long teamId,
            @Size(max = 255, message = "Notes must be 255 characters or fewer.") String notes
    ) {}

    public record ReassignRequest(
            @NotNull(message = "Team id is required.") Long teamId,
            @Size(max = 255, message = "Notes must be 255 characters or fewer.") String notes
    ) {}

    public record UpdateAssignmentStatusRequest(
            @NotBlank(message = "Status is required.") String status,
            @Size(max = 500, message = "Note must be 500 characters or fewer.") String note
    ) {}

    /** Status is optional so a rescuer can post a progress note or position without moving the status. */
    public record RescuerStatusRequest(
            String status,
            @Size(max = 500, message = "Note must be 500 characters or fewer.") String note,
            @DecimalMin(value = "-90.0", message = "Latitude must be between -90 and 90.")
            @DecimalMax(value = "90.0", message = "Latitude must be between -90 and 90.") Double latitude,
            @DecimalMin(value = "-180.0", message = "Longitude must be between -180 and 180.")
            @DecimalMax(value = "180.0", message = "Longitude must be between -180 and 180.") Double longitude
    ) {}

    public record AvailabilityRequest(@NotBlank(message = "Availability is required.") String status) {}

    public record LocationRequest(
            @NotNull(message = "Latitude is required.")
            @DecimalMin(value = "-90.0", message = "Latitude must be between -90 and 90.")
            @DecimalMax(value = "90.0", message = "Latitude must be between -90 and 90.") Double latitude,
            @NotNull(message = "Longitude is required.")
            @DecimalMin(value = "-180.0", message = "Longitude must be between -180 and 180.")
            @DecimalMax(value = "180.0", message = "Longitude must be between -180 and 180.") Double longitude
    ) {}

    public record RescuerProfileResponse(
            String name,
            TeamResponse team,
            long activeCount,
            long completedCount,
            long cancelledCount,
            Double averageResolutionMinutes
    ) {}

    /** A request as seen by the rescuer it is assigned to. Contact data and exact position are only
     *  included while the assignment is open. */
    public record RescuerRequestResponse(
            Long assignmentId,
            Long sosAlertId,
            String publicCode,
            String category,
            String severity,
            String description,
            String locationLabel,
            Double latitude,
            Double longitude,
            String requesterName,
            String requesterPhone,
            String emergencyContactName,
            String emergencyContactPhone,
            String status,
            String internalNotes,
            boolean open,
            List<TimelineEntry> timeline,
            String createdAt,
            String updatedAt
    ) {}

    public record TeamResponse(
            Long id,
            String name,
            String specialty,
            String status,
            Double latitude,
            Double longitude,
            int memberCount
    ) {
        public static TeamResponse from(RescueTeam team) {
            return new TeamResponse(
                    team.getId(),
                    team.getName(),
                    team.getSpecialty(),
                    team.getStatus(),
                    team.getLatitude(),
                    team.getLongitude(),
                    team.getMemberCount()
            );
        }
    }

    public record AssignmentResponse(
            Long id,
            Long sosAlertId,
            String sosPublicCode,
            Long teamId,
            String teamName,
            String category,
            String notes,
            String status,
            String severity,
            String createdAt,
            String updatedAt
    ) {}
}
