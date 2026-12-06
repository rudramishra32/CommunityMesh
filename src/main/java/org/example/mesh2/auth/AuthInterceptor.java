package org.example.mesh2.auth;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.example.mesh2.account.UserAccount;
import org.example.mesh2.common.ApiException;
import org.example.mesh2.common.RequestContext;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;

@Component
public class AuthInterceptor implements HandlerInterceptor {
    public static final String TOKEN_HEADER = "X-Auth-Token";

    private final AuthService authService;

    public AuthInterceptor(AuthService authService) {
        this.authService = authService;
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        RequestContext.clear();
        if ("OPTIONS".equalsIgnoreCase(request.getMethod())) {
            return true;
        }

        String path = request.getRequestURI();
        String contextPath = request.getContextPath();
        if (contextPath != null && !contextPath.isEmpty() && path.startsWith(contextPath)) {
            path = path.substring(contextPath.length());
        }
        AccessPolicy.Rule rule = AccessPolicy.ruleFor(request.getMethod(), path);
        if (rule == AccessPolicy.Rule.PUBLIC) {
            // Login and signup ignore any stale token the browser may still be holding.
            return true;
        }

        String token = request.getHeader(TOKEN_HEADER);
        if (token == null || token.isBlank()) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "Please log in to continue.");
        }
        UserAccount user = authService.resolveUser(token);
        RequestContext.setCurrentUser(user);

        if (!AccessPolicy.permits(rule, user.getRole())) {
            RequestContext.clear();
            throw new ApiException(HttpStatus.FORBIDDEN, "You do not have permission to access this resource.");
        }
        return true;
    }

    @Override
    public void afterCompletion(HttpServletRequest request, HttpServletResponse response, Object handler, Exception ex) {
        RequestContext.clear();
    }
}
