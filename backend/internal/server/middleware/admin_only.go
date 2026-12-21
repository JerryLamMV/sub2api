package middleware

import (
	"github.com/Wei-Shaw/sub2api/internal/service"

	"github.com/gin-gonic/gin"
)

// AdminOnly 管理员权限中间件
// 必须在JWTAuth中间件之后使用
func AdminOnly() gin.HandlerFunc {
	return func(c *gin.Context) {
		role, ok := GetUserRoleFromContext(c)
		if !ok {
			AbortWithError(c, 401, "UNAUTHORIZED", "User not found in context")
			return
		}

		// 检查是否为管理员
		if role != service.RoleAdmin {
			AbortWithError(c, 403, "FORBIDDEN", "Admin access required")
			return
		}

		c.Next()
	}
}

// IsSuperAdmin accepts only the grant loaded by JWT admin authentication.
func IsSuperAdmin(c *gin.Context) bool {
	role, _ := GetUserRoleFromContext(c)
	return role == service.RoleAdmin && c.GetString("auth_method") == service.AuditAuthMethodJWT && c.GetBool("is_super_admin")
}

func SuperAdminOnly(c *gin.Context) {
	if !IsSuperAdmin(c) {
		AbortWithError(c, 403, "SUPER_ADMIN_REQUIRED", "Super administrator session required")
		return
	}
	c.Next()
}
