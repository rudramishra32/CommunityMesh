package org.example.mesh2.common;

import org.example.mesh2.account.UserAccount;
import org.example.mesh2.account.UserRole;
import org.springframework.http.HttpStatus;

public final class RequestContext {
    private static final ThreadLocal<UserAccount> CURRENT_USER = new ThreadLocal<>();

    private RequestContext() {}

    public static void setCurrentUser(UserAccount user) {
        CURRENT_USER.set(user);
    }

    public static UserAccount getCurrentUser() {
        return CURRENT_USER.get();
    }

    public static UserAccount requireCurrentUser() {
        UserAccount user = CURRENT_USER.get();
        if (user == null) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "Please log in to continue.");
        }
        return user;
    }

    /** Service-level authorization, so permissions hold even if a route rule is missed. */
    public static UserAccount requireRole(UserRole... roles) {
        UserAccount user = requireCurrentUser();
        for (UserRole role : roles) {
            if (user.getRole() == role) {
                return user;
            }
        }
        throw new ApiException(HttpStatus.FORBIDDEN, "You do not have permission to perform this action.");
    }

    public static void clear() {
        CURRENT_USER.remove();
    }
}
