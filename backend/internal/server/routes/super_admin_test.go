//go:build unit

package routes

import (
	"context"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/Wei-Shaw/sub2api/internal/handler"
	adminhandler "github.com/Wei-Shaw/sub2api/internal/handler/admin"
	"github.com/Wei-Shaw/sub2api/internal/server/middleware"
	"github.com/Wei-Shaw/sub2api/internal/service"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
)

type securityUsers struct{ scopedRouteUsers }

func (*securityUsers) GetByID(context.Context, int64) (*service.User, error) {
	return &service.User{ID: 9, Role: service.RoleAdmin, Status: service.StatusActive, IsSuperAdmin: true, TotpEnabled: true}, nil
}

type securityGrants struct {
	service.TotpCache
	granted bool
}

func (g *securityGrants) HasStepUpGrant(_ context.Context, id int64, session string) (bool, error) {
	return g.granted && id == 9 && session == "session", nil
}

func TestSuperAdminRoutesRequireVerifiedSessionEvenWithOptionalStepUpOff(t *testing.T) {
	grants := &securityGrants{}
	users := &securityUsers{}
	settings := adminhandler.NewSettingHandler(nil, nil, nil, nil, nil, nil, nil)
	settings.SetStepUpDeps(service.NewTotpService(users, nil, grants, nil, nil, nil), service.NewUserService(users, nil, nil, nil))
	for _, tc := range []struct {
		method          string
		super, verified bool
		status          int
	}{
		{"admin_api_key", true, true, 403}, {"mcp_oauth", true, true, 403}, {"jwt", false, true, 403}, {"jwt", true, false, 403}, {"jwt", true, true, 400},
	} {
		auth := middleware.AdminAuthMiddleware(func(c *gin.Context) {
			c.Set("auth_method", tc.method)
			c.Set("is_super_admin", tc.super)
			c.Set(string(middleware.ContextKeyUserRole), service.RoleAdmin)
			c.Set(string(middleware.ContextKeyUser), middleware.AuthSubject{UserID: 9})
			c.Set(middleware.ContextKeySessionID, "session")
			c.Next()
		})
		grants.granted = tc.verified
		r := gin.New()
		RegisterAdminRoutes(r.Group("/api/v1"), &handler.Handlers{Admin: &handler.AdminHandlers{Setting: settings}}, auth, func(c *gin.Context) { c.Next() }, func(c *gin.Context) { c.Next() }, nil, nil)
		for _, path := range []string{"/users/1/super-admin", "/settings/security-redaction", "/risk-control/config", "/prompt-audit/config"} {
			w := httptest.NewRecorder()
			r.ServeHTTP(w, httptest.NewRequest("PUT", "/api/v1/admin"+path, strings.NewReader("{")))
			// Only a verified super admin reaches the invalid JSON payload.
			require.Equal(t, tc.status, w.Code, path+" "+w.Body.String())
			if tc.method == "jwt" && tc.super && !tc.verified {
				require.Contains(t, w.Body.String(), "STEP_UP_REQUIRED")
			}
		}
	}
}
