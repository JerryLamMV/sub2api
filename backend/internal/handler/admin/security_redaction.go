package admin

import (
	"encoding/json"
	"net/http"

	"github.com/Wei-Shaw/sub2api/internal/pkg/response"
	"github.com/Wei-Shaw/sub2api/internal/server/middleware"
	"github.com/gin-gonic/gin"
)

func (h *SettingHandler) GetSecurityRedaction(c *gin.Context) {
	p, err := h.settingService.SecurityRedaction(c.Request.Context())
	if err != nil {
		response.ErrorFrom(c, err)
		return
	}
	response.Success(c, p)
}

func (h *SettingHandler) UpdateSecurityRedaction(c *gin.Context) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 16384)
	var raw json.RawMessage
	if c.ShouldBindJSON(&raw) != nil {
		response.BadRequest(c, "Invalid redaction policy")
		return
	}
	p, err := h.settingService.SaveSecurityRedaction(c.Request.Context(), string(raw))
	if err != nil {
		response.ErrorFrom(c, err)
		return
	}
	middleware.SetAuditExtra(c, gin.H{"field_count": len(p.ExtraKeys), "store_full_prompt": p.StoreFullPrompt, "show_full_prompt": p.ShowFullPrompt})
	response.Success(c, p)
}

func (h *SettingHandler) RequireOriginalAccess(c *gin.Context) {
	c.Header("Cache-Control", "no-store")
	p, err := h.settingService.SecurityRedaction(c.Request.Context())
	if err != nil || !p.ShowFullPrompt {
		middleware.AbortWithError(c, 403, "ORIGINAL_DISABLED", "Original prompt access disabled")
		return
	}
	c.Next()
}
