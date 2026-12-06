package org.example.mesh2.config;

import java.util.Map;
import org.example.mesh2.auth.AuthService;
import org.example.mesh2.common.ApiException;
import org.example.mesh2.mesh.MeshWebSocketHandler;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.config.annotation.EnableWebSocket;
import org.springframework.web.socket.config.annotation.WebSocketConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistry;
import org.springframework.web.socket.server.HandshakeInterceptor;

@Configuration
@EnableWebSocket
public class WebSocketConfig implements WebSocketConfigurer {
    private final MeshWebSocketHandler meshWebSocketHandler;
    private final AuthService authService;

    public WebSocketConfig(MeshWebSocketHandler meshWebSocketHandler, AuthService authService) {
        this.meshWebSocketHandler = meshWebSocketHandler;
        this.authService = authService;
    }

    @Override
    public void registerWebSocketHandlers(WebSocketHandlerRegistry registry) {
        registry.addHandler(meshWebSocketHandler, "/ws/mesh")
                .addInterceptors(tokenInterceptor())
                .setAllowedOrigins("*");
    }

    private HandshakeInterceptor tokenInterceptor() {
        return new HandshakeInterceptor() {
            @Override
            public boolean beforeHandshake(ServerHttpRequest request, ServerHttpResponse response,
                                           WebSocketHandler wsHandler, Map<String, Object> attributes) {
                if (request instanceof ServletServerHttpRequest servletRequest) {
                    String token = servletRequest.getServletRequest().getParameter("token");
                    if (token != null && !token.isBlank()) {
                        try {
                            authService.resolveUser(token);
                            attributes.put("token", token);
                            return true;
                        } catch (ApiException ex) {
                            return false;
                        }
                    }
                }
                // Mesh messages are only for signed-in users, so anonymous connections are refused.
                return false;
            }

            @Override
            public void afterHandshake(ServerHttpRequest request, ServerHttpResponse response,
                                       WebSocketHandler wsHandler, Exception exception) {
            }
        };
    }
}
