package org.example.mesh2.rescue;

import jakarta.validation.Valid;
import java.util.List;
import org.example.mesh2.rescue.RescueDtos.AvailabilityRequest;
import org.example.mesh2.rescue.RescueDtos.LocationRequest;
import org.example.mesh2.rescue.RescueDtos.RescuerProfileResponse;
import org.example.mesh2.rescue.RescueDtos.RescuerRequestResponse;
import org.example.mesh2.rescue.RescueDtos.RescuerStatusRequest;
import org.example.mesh2.rescue.RescueDtos.TeamResponse;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Everything a rescuer may do. All queries are scoped to the signed-in rescuer's own team. */
@RestController
@RequestMapping("/api/rescuer")
public class RescuerController {
    private final RescueService rescueService;

    public RescuerController(RescueService rescueService) {
        this.rescueService = rescueService;
    }

    @GetMapping("/me")
    public RescuerProfileResponse me() {
        return rescueService.rescuerProfile();
    }

    @GetMapping("/assignments")
    public List<RescuerRequestResponse> assignments() {
        return rescueService.rescuerAssignments();
    }

    @PutMapping("/assignments/{id}/status")
    public RescuerRequestResponse update(@PathVariable Long id, @Valid @RequestBody RescuerStatusRequest request) {
        return rescueService.rescuerUpdate(id, request);
    }

    @PutMapping("/availability")
    public TeamResponse availability(@Valid @RequestBody AvailabilityRequest request) {
        return rescueService.rescuerSetAvailability(request.status());
    }

    @PutMapping("/location")
    public TeamResponse location(@Valid @RequestBody LocationRequest request) {
        return rescueService.rescuerSetLocation(request.latitude(), request.longitude());
    }
}
