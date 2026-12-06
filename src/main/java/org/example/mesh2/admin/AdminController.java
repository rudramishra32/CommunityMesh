package org.example.mesh2.admin;

import jakarta.validation.Valid;
import java.util.List;
import java.util.Map;
import org.example.mesh2.admin.AdminDtos.AdminUserResponse;
import org.example.mesh2.admin.AdminDtos.ChangeRoleRequest;
import org.example.mesh2.admin.AdminDtos.EnabledRequest;
import org.example.mesh2.admin.AdminDtos.LinkTeamRequest;
import org.example.mesh2.audit.ActivityLogService.ActivityEntry;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/admin")
public class AdminController {
    private final AdminService adminService;

    public AdminController(AdminService adminService) {
        this.adminService = adminService;
    }

    @GetMapping("/users")
    public List<AdminUserResponse> users(@RequestParam(required = false) String role) {
        return adminService.listUsers(role);
    }

    @PutMapping("/users/{id}/role")
    public AdminUserResponse changeRole(@PathVariable Long id, @Valid @RequestBody ChangeRoleRequest request) {
        return adminService.changeRole(id, request);
    }

    @PutMapping("/users/{id}/team")
    public AdminUserResponse linkTeam(@PathVariable Long id, @RequestBody LinkTeamRequest request) {
        return adminService.linkTeam(id, request.teamId());
    }

    @PutMapping("/users/{id}/enabled")
    public AdminUserResponse setEnabled(@PathVariable Long id, @Valid @RequestBody EnabledRequest request) {
        return adminService.setEnabled(id, request.enabled());
    }

    @GetMapping("/activity")
    public List<ActivityEntry> activity(@RequestParam(defaultValue = "50") int limit) {
        return adminService.activity(limit);
    }

    @GetMapping("/reports")
    public Map<String, Object> reports() {
        return adminService.reports();
    }
}
