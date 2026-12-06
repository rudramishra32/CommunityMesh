package org.example.mesh2.auth;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Locale;
import org.example.mesh2.account.UserRole;

/**
 * Central, framework-free description of who may call which API path.
 * Anything not explicitly listed requires a logged-in user, and paths that cannot be
 * normalised safely are treated as admin-only (fail closed).
 */
public final class AccessPolicy {
    public enum Rule { PUBLIC, AUTHENTICATED, RESPONDER, ADMIN }

    private AccessPolicy() {}

    public static Rule ruleFor(String method, String rawPath) {
        String path = normalize(rawPath);
        if (path == null) {
            return Rule.ADMIN;
        }
        String verb = method == null ? "" : method.toUpperCase(Locale.ROOT);
        boolean read = verb.equals("GET") || verb.equals("HEAD");

        if (path.equals("/api/accounts/signup") || path.equals("/api/accounts/login")) {
            return Rule.PUBLIC;
        }
        if (isUnder(path, "/api/accounts")) {
            return Rule.AUTHENTICATED;
        }
        if (isUnder(path, "/api/admin")) {
            return Rule.ADMIN;
        }
        if (isUnder(path, "/api/rescuer")) {
            return Rule.RESPONDER;
        }
        if (isUnder(path, "/api/rescue") || isUnder(path, "/api/dashboard")) {
            return Rule.ADMIN;
        }
        if (isUnder(path, "/api/incidents")) {
            return read ? Rule.AUTHENTICATED : Rule.ADMIN;
        }
        if (isUnder(path, "/api/sos")) {
            if (path.equals("/api/sos")) {
                return verb.equals("POST") ? Rule.AUTHENTICATED : Rule.ADMIN;
            }
            if (path.equals("/api/sos/mine") || path.matches("/api/sos/\\d+/cancel")) {
                return Rule.AUTHENTICATED;
            }
            return Rule.ADMIN;
        }
        if (isUnder(path, "/api/nodes")) {
            return path.equals("/api/nodes") && read ? Rule.ADMIN : Rule.AUTHENTICATED;
        }
        return Rule.AUTHENTICATED;
    }

    public static boolean permits(Rule rule, UserRole role) {
        return switch (rule) {
            case PUBLIC, AUTHENTICATED -> role != null || rule == Rule.PUBLIC;
            case RESPONDER -> role == UserRole.RESPONDER;
            case ADMIN -> role == UserRole.ADMIN;
        };
    }

    /** Removes path parameters, decodes escapes, resolves dot segments and trailing slashes. */
    static String normalize(String rawPath) {
        if (rawPath == null || rawPath.isBlank()) {
            return null;
        }
        try {
            String path = rawPath;
            int query = path.indexOf('?');
            if (query >= 0) {
                path = path.substring(0, query);
            }
            path = path.replaceAll(";[^/]*", "").replaceAll("/{2,}", "/");
            String decoded = new URI(path).normalize().getPath();
            if (decoded == null) {
                return null;
            }
            decoded = decoded.replaceAll("/{2,}", "/");
            if (decoded.length() > 1 && decoded.endsWith("/")) {
                decoded = decoded.substring(0, decoded.length() - 1);
            }
            return decoded;
        } catch (URISyntaxException ex) {
            return null;
        }
    }

    private static boolean isUnder(String path, String base) {
        return path.equals(base) || path.startsWith(base + "/");
    }
}
