package org.example.mesh2.admin;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;

public final class AdminDtos {
    private AdminDtos() {}

    public record AdminUserResponse(
            Long id,
            String firstName,
            String lastName,
            String email,
            String phone,
            String role,
            boolean enabled,
            Long rescueTeamId,
            String rescueTeamName,
            String lastSeenAt,
            String createdAt
    ) {}

    public record ChangeRoleRequest(
            @NotBlank(message = "Role is required.") String role,
            Long teamId
    ) {}

    /** A null teamId unlinks the rescuer from their team. */
    public record LinkTeamRequest(Long teamId) {}

    public record EnabledRequest(@NotNull(message = "Enabled flag is required.") Boolean enabled) {}
}
