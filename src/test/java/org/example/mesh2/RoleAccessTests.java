package org.example.mesh2;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.ResultActions;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Role-based access control: every rule here is enforced by the API, not by hiding UI. */
@SpringBootTest
@AutoConfigureMockMvc
class RoleAccessTests {
    private static final String TOKEN = "X-Auth-Token";

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    /* --------------------------- anonymous & wrong-role access --------------------------- */

    @Test
    void anonymousUsersCannotReadAnyProtectedEndpoint() throws Exception {
        String[] paths = {"/api/dashboard", "/api/sos", "/api/sos/active", "/api/sos/mine", "/api/sos/1",
                "/api/rescue/teams", "/api/rescue/assignments", "/api/nodes", "/api/map", "/api/mesh/messages",
                "/api/mesh/status", "/api/incidents", "/api/incidents/1", "/api/admin/users", "/api/admin/reports",
                "/api/admin/activity", "/api/rescuer/me", "/api/rescuer/assignments", "/api/accounts/me"};
        for (String path : paths) {
            mockMvc.perform(get(path)).andExpect(status().isUnauthorized());
        }
    }

    @Test
    void citizenCannotReachStaffOrAdminEndpoints() throws Exception {
        String citizen = login("citizen@mesh.local");
        String[] paths = {"/api/dashboard", "/api/sos", "/api/sos/active", "/api/sos/1", "/api/rescue/teams",
                "/api/rescue/assignments", "/api/nodes", "/api/admin/users", "/api/admin/reports",
                "/api/admin/activity", "/api/rescuer/me", "/api/rescuer/assignments"};
        for (String path : paths) {
            mockMvc.perform(get(path).header(TOKEN, citizen)).andExpect(status().isForbidden());
        }
        send(post("/api/incidents"), citizen, "{\"title\":\"x\",\"type\":\"FIRE\",\"sector\":\"x\"}").andExpect(status().isForbidden());
        send(post("/api/rescue/assign"), citizen, "{\"sosAlertId\":1,\"teamId\":1}").andExpect(status().isForbidden());
        send(post("/api/rescue/teams"), citizen, "{\"name\":\"n\",\"specialty\":\"s\"}").andExpect(status().isForbidden());
        send(put("/api/sos/1/status"), citizen, "{\"status\":\"RESOLVED\"}").andExpect(status().isForbidden());
        send(put("/api/admin/users/1/role"), citizen, "{\"role\":\"ADMIN\"}").andExpect(status().isForbidden());
    }

    @Test
    void rescuerCannotReachAdminOrSystemWideEndpoints() throws Exception {
        String rescuer = login("responder@mesh.local");
        String[] paths = {"/api/dashboard", "/api/sos", "/api/sos/active", "/api/sos/1", "/api/rescue/teams",
                "/api/rescue/assignments", "/api/nodes", "/api/admin/users", "/api/admin/reports", "/api/admin/activity"};
        for (String path : paths) {
            mockMvc.perform(get(path).header(TOKEN, rescuer)).andExpect(status().isForbidden());
        }
        send(post("/api/incidents"), rescuer, "{\"title\":\"x\",\"type\":\"FIRE\",\"sector\":\"x\"}").andExpect(status().isForbidden());
        send(post("/api/rescue/assign"), rescuer, "{\"sosAlertId\":1,\"teamId\":1}").andExpect(status().isForbidden());
    }

    @Test
    void adminHasNoRescuerDashboardAndStaleTokenDoesNotBlockLogin() throws Exception {
        mockMvc.perform(get("/api/rescuer/me").header(TOKEN, login("admin@mesh.local"))).andExpect(status().isForbidden());
        mockMvc.perform(post("/api/accounts/login").header(TOKEN, "stale-token-from-an-old-session")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"citizen@mesh.local\",\"password\":\"password123\"}"))
                .andExpect(status().isOk());
    }

    @Test
    void encodedAndDotSegmentPathsDoNotBypassAdminRules() throws Exception {
        String citizen = login("citizen@mesh.local");
        for (String path : new String[]{"/api/%64ashboard", "/api/mesh/../dashboard", "/api//dashboard"}) {
            int code = mockMvc.perform(get(path).header(TOKEN, citizen)).andReturn().getResponse().getStatus();
            assertTrue(code == 403 || code == 404 || code == 400, "Unexpected status " + code + " for " + path);
        }
    }

    /* ----------------------------------- citizen isolation ----------------------------------- */

    @Test
    void citizenSeesOnlyOwnRequestsAndCannotCancelOthers() throws Exception {
        String neha = login("citizen@mesh.local");
        String karan = login("citizen2@mesh.local");
        JsonNode karanSos = json(send(post("/api/sos"), karan, "{\"category\":\"Medical\",\"description\":\"Karan only\"}")
                .andExpect(status().isCreated()));
        String karanCode = karanSos.path("publicCode").asText();
        long karanId = karanSos.path("id").asLong();

        JsonNode nehaList = json(mockMvc.perform(get("/api/sos/mine").header(TOKEN, neha)).andExpect(status().isOk()));
        for (JsonNode item : nehaList) {
            assertFalse(karanCode.equals(item.path("publicCode").asText()), "Another user's request leaked");
        }
        mockMvc.perform(post("/api/sos/" + karanId + "/cancel").header(TOKEN, neha)).andExpect(status().isNotFound());

        JsonNode karanList = json(mockMvc.perform(get("/api/sos/mine").header(TOKEN, karan)).andExpect(status().isOk()));
        JsonNode mine = findByCode(karanList, karanCode);
        assertEquals("RECEIVED", mine.path("status").asText());
        assertTrue(mine.path("rescuer").isNull(), "Rescuer must not be shown before assignment");
        assertTrue(mine.path("cancellable").asBoolean());
        assertTrue(mine.path("reporterId").isMissingNode(), "Tracking view must not expose internal ids");
        assertTrue(mine.path("assignedTeamId").isMissingNode());
        assertEquals("RECEIVED", mine.path("timeline").get(0).path("status").asText());
    }

    @Test
    void citizenCanCancelUnassignedRequestOnlyOnce() throws Exception {
        String citizen = login("citizen@mesh.local");
        long id = json(send(post("/api/sos"), citizen, "{\"category\":\"Evacuation\",\"description\":\"Cancel me\"}")).path("id").asLong();
        mockMvc.perform(post("/api/sos/" + id + "/cancel").header(TOKEN, citizen))
                .andExpect(status().isOk());
        mockMvc.perform(post("/api/sos/" + id + "/cancel").header(TOKEN, citizen))
                .andExpect(status().isConflict());
    }

    @Test
    void nonAdminIncidentViewHidesOperationalCountersAndMapIsScoped() throws Exception {
        String citizen = login("citizen@mesh.local");
        JsonNode incidents = json(mockMvc.perform(get("/api/incidents").header(TOKEN, citizen)).andExpect(status().isOk()));
        assertTrue(incidents.size() > 0);
        for (JsonNode incident : incidents) {
            assertTrue(incident.path("activeSosCount").isNull());
            assertTrue(incident.path("responseTeamCount").isNull());
        }
        JsonNode map = json(mockMvc.perform(get("/api/map").header(TOKEN, citizen)).andExpect(status().isOk()));
        assertEquals(0, map.path("teams").size());
        assertEquals(0, map.path("nodes").size());
        for (JsonNode alert : map.path("sosAlerts")) {
            assertEquals("Neha Citizen", alert.path("reporterName").asText());
        }
    }

    /* ------------------------- end-to-end rescue flow with rescuer scoping ------------------------- */

    @Test
    void assignedRescuerSeesOnlyTheirRequestAndMustFollowTheWorkflow() throws Exception {
        String admin = login("admin@mesh.local");
        String citizen = login("citizen@mesh.local");
        String otherRescuer = login("responder@mesh.local");
        Account rescuer = signup("flow-rescuer");
        long teamId = promoteToRescuer(admin, rescuer);
        String rescuerToken = rescuer.token;

        JsonNode sos = json(send(post("/api/sos"), citizen,
                "{\"category\":\"Trapped\",\"description\":\"Flow test\",\"latitude\":28.61,\"longitude\":77.2,\"locationLabel\":\"Test lane\"}")
                .andExpect(status().isCreated()));
        long sosId = sos.path("id").asLong();
        String code = sos.path("publicCode").asText();

        // Nothing assigned yet: rescuer sees nothing, requester sees no rescuer.
        assertEquals(0, json(mockMvc.perform(get("/api/rescuer/assignments").header(TOKEN, rescuerToken)).andExpect(status().isOk())).size());

        long assignmentId = json(send(post("/api/rescue/assign"), admin,
                "{\"sosAlertId\":" + sosId + ",\"teamId\":" + teamId + ",\"notes\":\"Internal brief\"}")
                .andExpect(status().isOk())).path("id").asLong();

        JsonNode mine = findByCode(json(mockMvc.perform(get("/api/sos/mine").header(TOKEN, citizen))), code);
        assertEquals("ASSIGNED", mine.path("status").asText());
        assertFalse(mine.path("rescuer").isNull(), "Rescuer team is shown after assignment");
        assertTrue(mine.path("rescuer").path("phone").isMissingNode(), "No contact details for requester view");
        assertFalse(mine.toString().contains("Internal brief"), "Internal admin notes must not reach the requester");

        // Assigned rescuer sees it with location and contact; another rescuer does not.
        JsonNode view = findByCode(json(mockMvc.perform(get("/api/rescuer/assignments").header(TOKEN, rescuerToken))), code);
        assertTrue(view.path("open").asBoolean());
        assertFalse(view.path("latitude").isNull());
        assertEquals("Internal brief", view.path("internalNotes").asText());
        for (JsonNode item : json(mockMvc.perform(get("/api/rescuer/assignments").header(TOKEN, otherRescuer)))) {
            assertFalse(code.equals(item.path("publicCode").asText()), "Other rescuer can see an unassigned request");
        }
        send(put("/api/rescuer/assignments/" + assignmentId + "/status"), otherRescuer, "{\"status\":\"EN_ROUTE\"}")
                .andExpect(status().isNotFound());

        // Workflow: no skipping, no reversing, no input validation bypass.
        String url = "/api/rescuer/assignments/" + assignmentId + "/status";
        send(put(url), rescuerToken, "{\"status\":\"IN_PROGRESS\"}").andExpect(status().isConflict());
        send(put(url), rescuerToken, "{\"status\":\"RESOLVED\"}").andExpect(status().isConflict());
        send(put(url), rescuerToken, "{\"status\":\"CANCELLED\"}").andExpect(status().isConflict());
        send(put(url), rescuerToken, "{\"status\":\"nonsense\"}").andExpect(status().isBadRequest());
        send(put(url), rescuerToken, "{}").andExpect(status().isBadRequest());
        send(put(url), rescuerToken, "{\"status\":\"EN_ROUTE\",\"note\":\"Leaving base\",\"latitude\":28.6,\"longitude\":77.2}")
                .andExpect(status().isOk());
        send(put(url), rescuerToken, "{\"note\":\"Road partly blocked, using alternate route\"}").andExpect(status().isOk());
        send(put(url), rescuerToken, "{\"status\":\"IN_PROGRESS\"}").andExpect(status().isOk());
        send(put(url), rescuerToken, "{\"status\":\"RESOLVED\",\"note\":\"Person is safe\"}").andExpect(status().isOk());
        send(put(url), rescuerToken, "{\"note\":\"too late\"}").andExpect(status().isConflict());

        // Requester sees the whole timeline, including notes written for them.
        JsonNode done = findByCode(json(mockMvc.perform(get("/api/sos/mine").header(TOKEN, citizen))), code);
        assertEquals("RESOLVED", done.path("status").asText());
        assertFalse(done.path("cancellable").asBoolean());
        String timeline = done.path("timeline").toString();
        for (String expected : new String[]{"RECEIVED", "ASSIGNED", "EN_ROUTE", "IN_PROGRESS", "RESOLVED",
                "Leaving base", "alternate route", "Person is safe"}) {
            assertTrue(timeline.contains(expected), "Timeline is missing " + expected);
        }

        // History no longer exposes the requester's contact data or exact position to the rescuer.
        JsonNode closed = findByCode(json(mockMvc.perform(get("/api/rescuer/assignments").header(TOKEN, rescuerToken))), code);
        assertFalse(closed.path("open").asBoolean());
        assertTrue(closed.path("latitude").isNull());
        assertTrue(closed.path("requesterPhone").isNull());

        JsonNode profile = json(mockMvc.perform(get("/api/rescuer/me").header(TOKEN, rescuerToken)).andExpect(status().isOk()));
        assertEquals(1, profile.path("completedCount").asInt());
        assertEquals("AVAILABLE", profile.path("team").path("status").asText());

        // The audit trail recorded the dispatch.
        String activity = mockMvc.perform(get("/api/admin/activity?limit=100").header(TOKEN, admin))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertTrue(activity.contains("ASSIGNED") && activity.contains(code));
    }

    @Test
    void rescuerAvailabilityControlsDispatchAndMapIsScopedToTheirTeam() throws Exception {
        String admin = login("admin@mesh.local");
        Account rescuer = signup("availability-rescuer");
        long teamId = promoteToRescuer(admin, rescuer);
        String citizen = login("citizen@mesh.local");
        long sosId = json(send(post("/api/sos"), citizen, "{\"category\":\"Medical\",\"description\":\"Availability\"}")).path("id").asLong();

        send(put("/api/rescuer/availability"), rescuer.token, "{\"status\":\"OFFLINE\"}").andExpect(status().isOk());
        send(post("/api/rescue/assign"), admin, "{\"sosAlertId\":" + sosId + ",\"teamId\":" + teamId + "}")
                .andExpect(status().isConflict());
        send(put("/api/rescuer/availability"), rescuer.token, "{\"status\":\"BUSY\"}").andExpect(status().isBadRequest());
        send(put("/api/rescuer/availability"), rescuer.token, "{\"status\":\"AVAILABLE\"}").andExpect(status().isOk());
        send(post("/api/rescue/assign"), admin, "{\"sosAlertId\":" + sosId + ",\"teamId\":" + teamId + "}")
                .andExpect(status().isOk());
        send(put("/api/rescuer/availability"), rescuer.token, "{\"status\":\"OFFLINE\"}").andExpect(status().isConflict());

        JsonNode map = json(mockMvc.perform(get("/api/map").header(TOKEN, rescuer.token)).andExpect(status().isOk()));
        assertEquals(1, map.path("teams").size());
        assertEquals(1, map.path("sosAlerts").size());
        assertEquals(0, map.path("nodes").size());
    }

    @Test
    void adminCanReassignOverrideAndForwardSkipButNotReverse() throws Exception {
        String admin = login("admin@mesh.local");
        String citizen = login("citizen@mesh.local");
        Account first = signup("reassign-first");
        Account second = signup("reassign-second");
        long firstTeam = promoteToRescuer(admin, first);
        long secondTeam = promoteToRescuer(admin, second);
        JsonNode sos = json(send(post("/api/sos"), citizen, "{\"category\":\"Trapped\",\"description\":\"Reassign\"}"));
        String code = sos.path("publicCode").asText();
        long assignmentId = json(send(post("/api/rescue/assign"), admin,
                "{\"sosAlertId\":" + sos.path("id").asLong() + ",\"teamId\":" + firstTeam + "}")).path("id").asLong();

        send(post("/api/rescue/assignments/" + assignmentId + "/reassign"), admin, "{\"teamId\":" + firstTeam + "}")
                .andExpect(status().isConflict());
        send(post("/api/rescue/assignments/" + assignmentId + "/reassign"), admin, "{\"teamId\":" + secondTeam + "}")
                .andExpect(status().isOk());

        assertEquals(0, countByCode(json(mockMvc.perform(get("/api/rescuer/assignments").header(TOKEN, first.token))), code));
        assertEquals(1, countByCode(json(mockMvc.perform(get("/api/rescuer/assignments").header(TOKEN, second.token))), code));

        send(put("/api/rescue/assignments/" + assignmentId + "/status"), admin, "{\"status\":\"IN_PROGRESS\"}").andExpect(status().isOk());
        send(put("/api/rescue/assignments/" + assignmentId + "/status"), admin, "{\"status\":\"ASSIGNED\"}").andExpect(status().isConflict());
        send(put("/api/rescue/assignments/" + assignmentId + "/status"), admin, "{\"status\":\"CANCELLED\",\"note\":\"Stood down\"}")
                .andExpect(status().isOk());
        send(post("/api/rescue/assignments/" + assignmentId + "/reassign"), admin, "{\"teamId\":" + firstTeam + "}")
                .andExpect(status().isConflict());
    }

    /* --------------------------------- admin user management --------------------------------- */

    @Test
    void adminCanManageRolesButCannotLockOutOrDisableTheWrongAccounts() throws Exception {
        String admin = login("admin@mesh.local");
        long adminId = userId(admin, "admin@mesh.local");
        send(put("/api/admin/users/" + adminId + "/role"), admin, "{\"role\":\"CITIZEN\"}").andExpect(status().isConflict());
        send(put("/api/admin/users/" + adminId + "/enabled"), admin, "{\"enabled\":false}").andExpect(status().isConflict());
        send(put("/api/admin/users/" + adminId + "/role"), admin, "{\"role\":\"GOD\"}").andExpect(status().isBadRequest());

        Account victim = signup("disable-me");
        long victimId = userId(admin, victim.email);
        send(put("/api/admin/users/" + victimId + "/enabled"), admin, "{\"enabled\":false}").andExpect(status().isOk());
        mockMvc.perform(get("/api/accounts/me").header(TOKEN, victim.token)).andExpect(status().isUnauthorized());
        mockMvc.perform(post("/api/accounts/login").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + victim.email + "\",\"password\":\"valid-password\"}"))
                .andExpect(status().isForbidden());
        send(put("/api/admin/users/" + victimId + "/enabled"), admin, "{\"enabled\":true}").andExpect(status().isOk());
        mockMvc.perform(post("/api/accounts/login").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + victim.email + "\",\"password\":\"valid-password\"}"))
                .andExpect(status().isOk());

        // Promote then demote: the role change is effective immediately on the existing session.
        send(put("/api/admin/users/" + victimId + "/role"), admin, "{\"role\":\"RESPONDER\"}").andExpect(status().isOk());
        mockMvc.perform(get("/api/rescuer/me").header(TOKEN, victim.token)).andExpect(status().isUnauthorized()); // session was cleared on disable
        String fresh = login(victim.email, "valid-password");
        mockMvc.perform(get("/api/rescuer/me").header(TOKEN, fresh)).andExpect(status().isOk());
        send(put("/api/admin/users/" + victimId + "/role"), admin, "{\"role\":\"CITIZEN\"}").andExpect(status().isOk());
        mockMvc.perform(get("/api/rescuer/me").header(TOKEN, fresh)).andExpect(status().isForbidden());

        String list = mockMvc.perform(get("/api/admin/users").header(TOKEN, admin)).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        assertFalse(list.contains("passwordHash") || list.contains("$2a$"), "User list must never expose password hashes");
    }

    /* ------------------------------------------ helpers ------------------------------------------ */

    private record Account(String email, String token) {}

    private Account signup(String prefix) throws Exception {
        String email = prefix + "-" + UUID.randomUUID() + "@mesh.local";
        MvcResult result = mockMvc.perform(post("/api/accounts/signup").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"firstName\":\"Test\",\"lastName\":\"User\",\"email\":\"" + email
                                + "\",\"phone\":\"9000000000\",\"userType\":\"Citizen\",\"password\":\"valid-password\"}"))
                .andExpect(status().isCreated()).andReturn();
        return new Account(email, objectMapper.readTree(result.getResponse().getContentAsString()).path("token").asText());
    }

    /** Promotes the account to rescuer (which creates an individual team) and returns that team's id. */
    private long promoteToRescuer(String adminToken, Account account) throws Exception {
        long id = userId(adminToken, account.email);
        JsonNode updated = json(send(put("/api/admin/users/" + id + "/role"), adminToken, "{\"role\":\"RESPONDER\"}")
                .andExpect(status().isOk()));
        assertFalse(updated.path("rescueTeamId").isNull(), "Promoting to rescuer should link a team");
        return updated.path("rescueTeamId").asLong();
    }

    private long userId(String adminToken, String email) throws Exception {
        for (JsonNode user : json(mockMvc.perform(get("/api/admin/users").header(TOKEN, adminToken)).andExpect(status().isOk()))) {
            if (email.equals(user.path("email").asText())) {
                return user.path("id").asLong();
            }
        }
        throw new AssertionError("User not found: " + email);
    }

    private String login(String email) throws Exception {
        return login(email, "password123");
    }

    private String login(String email, String password) throws Exception {
        MvcResult result = mockMvc.perform(post("/api/accounts/login").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + email + "\",\"password\":\"" + password + "\"}"))
                .andExpect(status().isOk()).andReturn();
        return objectMapper.readTree(result.getResponse().getContentAsString()).path("token").asText();
    }

    private ResultActions send(org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder builder,
                               String token, String body) throws Exception {
        return mockMvc.perform(builder.header(TOKEN, token).contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private JsonNode json(ResultActions actions) throws Exception {
        return objectMapper.readTree(actions.andReturn().getResponse().getContentAsString());
    }

    private JsonNode findByCode(JsonNode list, String code) {
        for (JsonNode item : list) {
            if (code.equals(item.path("publicCode").asText())) {
                return item;
            }
        }
        throw new AssertionError("Request not found in list: " + code);
    }

    private int countByCode(JsonNode list, String code) {
        int count = 0;
        for (JsonNode item : list) {
            if (code.equals(item.path("publicCode").asText())) {
                count++;
            }
        }
        return count;
    }
}
