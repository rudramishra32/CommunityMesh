package org.example.mesh2;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import org.example.mesh2.auth.LoginAttemptLimiter;
import org.example.mesh2.common.ApiException;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

class LoginAttemptLimiterTests {

    @Test
    void locksAfterFiveFailuresAndResetsOnSuccess() {
        LoginAttemptLimiter limiter = new LoginAttemptLimiter();
        for (int i = 0; i < 5; i++) {
            assertDoesNotThrow(() -> limiter.checkAllowed("a@mesh.local"));
            limiter.recordFailure("a@mesh.local");
        }
        ApiException ex = assertThrows(ApiException.class, () -> limiter.checkAllowed("a@mesh.local"));
        assertEquals(HttpStatus.TOO_MANY_REQUESTS, ex.getStatus());

        // other accounts are unaffected
        assertDoesNotThrow(() -> limiter.checkAllowed("b@mesh.local"));

        limiter.recordSuccess("a@mesh.local");
        assertDoesNotThrow(() -> limiter.checkAllowed("a@mesh.local"));
    }
}
