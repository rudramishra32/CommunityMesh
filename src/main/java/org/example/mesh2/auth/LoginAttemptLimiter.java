package org.example.mesh2.auth;

import java.time.Duration;
import java.time.Instant;
import java.util.concurrent.ConcurrentHashMap;
import org.example.mesh2.common.ApiException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

/**
 * Simple in-memory brute-force protection: after MAX_FAILURES wrong passwords for the same email
 * within WINDOW, further logins for that email are refused until the lock expires.
 * State is kept per application instance (resets on restart), which is fine for a single server.
 */
@Component
public class LoginAttemptLimiter {
    static final int MAX_FAILURES = 5;
    static final Duration WINDOW = Duration.ofMinutes(15);

    private static final class Attempts {
        int failures;
        Instant windowStart;
    }

    private final ConcurrentHashMap<String, Attempts> attempts = new ConcurrentHashMap<>();

    /** Throws 429 if this email is currently locked out. Call before checking the password. */
    public void checkAllowed(String email) {
        Attempts a = attempts.get(email);
        if (a == null) {
            return;
        }
        synchronized (a) {
            if (a.windowStart != null && Instant.now().isAfter(a.windowStart.plus(WINDOW))) {
                attempts.remove(email, a);
                return;
            }
            if (a.failures >= MAX_FAILURES) {
                throw new ApiException(HttpStatus.TOO_MANY_REQUESTS,
                        "Too many failed login attempts. Please wait 15 minutes and try again.");
            }
        }
    }

    public void recordFailure(String email) {
        Attempts a = attempts.computeIfAbsent(email, key -> new Attempts());
        synchronized (a) {
            Instant now = Instant.now();
            if (a.windowStart == null || now.isAfter(a.windowStart.plus(WINDOW))) {
                a.windowStart = now;
                a.failures = 0;
            }
            a.failures++;
        }
    }

    public void recordSuccess(String email) {
        attempts.remove(email);
    }
}
