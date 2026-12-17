package handler

import (
	"context"
	"fmt"
	"net/http"
	"os"
	"strconv"
	"strings"

	"github.com/Wei-Shaw/sub2api/internal/pkg/response"
	middleware2 "github.com/Wei-Shaw/sub2api/internal/server/middleware"
	"github.com/Wei-Shaw/sub2api/internal/service"
	"github.com/gin-gonic/gin"
)

const imageStudioCreateBodyLimit = 48 << 20

type ImageStudioHandler struct {
	service imageStudioService
}

type imageStudioService interface {
	CreateJob(ctx context.Context, userID int64, req service.ImageStudioCreateJobRequest) (*service.ImageStudioJob, error)
	GetJob(ctx context.Context, userID, id int64) (*service.ImageStudioJob, error)
	ListJobs(ctx context.Context, userID int64, filter service.ImageStudioJobFilter) ([]*service.ImageStudioJob, int64, error)
	CancelJob(ctx context.Context, userID, id int64) (*service.ImageStudioJob, error)
	DeleteJob(ctx context.Context, userID, id int64) error
	ListAssets(ctx context.Context, userID int64, filter service.ImageStudioAssetFilter) ([]*service.ImageStudioAsset, int64, error)
	DeleteAsset(ctx context.Context, userID, id int64) error
	GetAssetForDownload(ctx context.Context, userID, id int64) (*service.ImageStudioAsset, string, error)
	GetJobInputFilePath(ctx context.Context, userID, jobID int64, index int) (string, string, error)
	ListTemplates(ctx context.Context, userID int64, filter service.ImageStudioTemplateFilter) ([]*service.ImageStudioTemplate, error)
	CreateTemplate(ctx context.Context, userID int64, tmpl service.ImageStudioTemplate) (*service.ImageStudioTemplate, error)
	UpdateTemplate(ctx context.Context, userID, id int64, patch service.ImageStudioTemplatePatch) (*service.ImageStudioTemplate, error)
	DeleteTemplate(ctx context.Context, userID, id int64) error
	UseTemplate(ctx context.Context, userID, id int64) (*service.ImageStudioTemplate, error)
}

func NewImageStudioHandler(imageStudioService imageStudioService) *ImageStudioHandler {
	return &ImageStudioHandler{service: imageStudioService}
}

func imageStudioUserID(c *gin.Context) (int64, bool) {
	subject, ok := middleware2.GetAuthSubjectFromContext(c)
	if !ok || subject.UserID <= 0 {
		response.Unauthorized(c, "User not authenticated")
		return 0, false
	}
	return subject.UserID, true
}

func parseImageStudioID(c *gin.Context, name string) (int64, bool) {
	raw := strings.TrimSpace(c.Param(name))
	id, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || id <= 0 {
		response.BadRequest(c, "invalid id")
		return 0, false
	}
	return id, true
}

func writeImageStudioError(c *gin.Context, err error) {
	if err == nil {
		return
	}
	if response.ErrorFrom(c, err) {
		return
	}
	response.Error(c, http.StatusInternalServerError, "image studio request failed")
}

func (h *ImageStudioHandler) CreateJob(c *gin.Context) {
	userID, ok := imageStudioUserID(c)
	if !ok {
		return
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, imageStudioCreateBodyLimit)
	var req service.ImageStudioCreateJobRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.BadRequest(c, "请求体无效")
		return
	}
	req.ClientIP = c.ClientIP()
	job, err := h.service.CreateJob(c.Request.Context(), userID, req)
	if err != nil {
		writeImageStudioError(c, err)
		return
	}
	c.Header("Cache-Control", "no-store")
	response.Success(c, job)
}

func (h *ImageStudioHandler) ListJobs(c *gin.Context) {
	userID, ok := imageStudioUserID(c)
	if !ok {
		return
	}
	page, pageSize := response.ParsePagination(c)
	keyword := c.Query("q")
	if strings.TrimSpace(keyword) == "" {
		keyword = c.Query("keyword")
	}
	jobs, total, err := h.service.ListJobs(c.Request.Context(), userID, service.ImageStudioJobFilter{
		Page:     page,
		PageSize: pageSize,
		Status:   c.Query("status"),
		Keyword:  keyword,
	})
	if err != nil {
		writeImageStudioError(c, err)
		return
	}
	c.Header("Cache-Control", "no-store")
	response.Paginated(c, jobs, total, page, pageSize)
}

func (h *ImageStudioHandler) GetJob(c *gin.Context) {
	userID, ok := imageStudioUserID(c)
	if !ok {
		return
	}
	id, ok := parseImageStudioID(c, "id")
	if !ok {
		return
	}
	job, err := h.service.GetJob(c.Request.Context(), userID, id)
	if err != nil {
		writeImageStudioError(c, err)
		return
	}
	c.Header("Cache-Control", "no-store")
	response.Success(c, job)
}

func (h *ImageStudioHandler) CancelJob(c *gin.Context) {
	userID, ok := imageStudioUserID(c)
	if !ok {
		return
	}
	id, ok := parseImageStudioID(c, "id")
	if !ok {
		return
	}
	job, err := h.service.CancelJob(c.Request.Context(), userID, id)
	if err != nil {
		writeImageStudioError(c, err)
		return
	}
	c.Header("Cache-Control", "no-store")
	response.Success(c, job)
}

func (h *ImageStudioHandler) DeleteJob(c *gin.Context) {
	userID, ok := imageStudioUserID(c)
	if !ok {
		return
	}
	id, ok := parseImageStudioID(c, "id")
	if !ok {
		return
	}
	if err := h.service.DeleteJob(c.Request.Context(), userID, id); err != nil {
		writeImageStudioError(c, err)
		return
	}
	response.Success(c, gin.H{"deleted": true})
}

func (h *ImageStudioHandler) ListAssets(c *gin.Context) {
	userID, ok := imageStudioUserID(c)
	if !ok {
		return
	}
	page, pageSize := response.ParsePagination(c)
	if strings.TrimSpace(c.Query("page_size")) == "" && strings.TrimSpace(c.Query("limit")) == "" {
		pageSize = 16
	}
	keyword := c.Query("q")
	if strings.TrimSpace(keyword) == "" {
		keyword = c.Query("keyword")
	}
	assets, total, err := h.service.ListAssets(c.Request.Context(), userID, service.ImageStudioAssetFilter{
		Page:        page,
		PageSize:    pageSize,
		Keyword:     keyword,
		Model:       c.Query("model"),
		Orientation: c.Query("orientation"),
	})
	if err != nil {
		writeImageStudioError(c, err)
		return
	}
	c.Header("Cache-Control", "no-store")
	response.Paginated(c, assets, total, page, pageSize)
}

func (h *ImageStudioHandler) DeleteAsset(c *gin.Context) {
	userID, ok := imageStudioUserID(c)
	if !ok {
		return
	}
	id, ok := parseImageStudioID(c, "id")
	if !ok {
		return
	}
	if err := h.service.DeleteAsset(c.Request.Context(), userID, id); err != nil {
		writeImageStudioError(c, err)
		return
	}
	response.Success(c, gin.H{"deleted": true})
}

func (h *ImageStudioHandler) GetAssetFile(c *gin.Context) {
	userID, ok := imageStudioUserID(c)
	if !ok {
		return
	}
	id, ok := parseImageStudioID(c, "id")
	if !ok {
		return
	}
	asset, path, err := h.service.GetAssetForDownload(c.Request.Context(), userID, id)
	if err != nil {
		writeImageStudioError(c, err)
		return
	}
	filename := fmt.Sprintf("image-studio-%d.%s", asset.ID, asset.OutputFormat)
	if strings.TrimSpace(asset.OutputFormat) == "" {
		filename = fmt.Sprintf("image-studio-%d.png", asset.ID)
	}
	serveImageStudioFile(c, path, asset.MimeType, filename)
}

func (h *ImageStudioHandler) GetJobInputFile(c *gin.Context) {
	userID, ok := imageStudioUserID(c)
	if !ok {
		return
	}
	jobID, ok := parseImageStudioID(c, "id")
	if !ok {
		return
	}
	rawIndex := strings.TrimSpace(c.Param("index"))
	index, err := strconv.Atoi(rawIndex)
	if err != nil || index < 0 {
		response.BadRequest(c, "invalid input index")
		return
	}
	path, mimeType, err := h.service.GetJobInputFilePath(c.Request.Context(), userID, jobID, index)
	if err != nil {
		writeImageStudioError(c, err)
		return
	}
	serveImageStudioFile(c, path, mimeType, fmt.Sprintf("reference-%d", index))
}

func serveImageStudioFile(c *gin.Context, path, mimeType, filename string) {
	file, err := os.Open(path)
	if err != nil {
		if os.IsNotExist(err) {
			response.NotFound(c, "file not found")
			return
		}
		response.InternalError(c, "failed to read file")
		return
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil || info.IsDir() {
		response.NotFound(c, "file not found")
		return
	}
	if strings.TrimSpace(mimeType) == "" {
		mimeType = "application/octet-stream"
	}
	c.Header("Content-Type", mimeType)
	c.Header("Cache-Control", "private, max-age=3600")
	disposition := "inline"
	if c.Query("download") == "1" || c.Query("download") == "true" {
		disposition = "attachment"
	}
	c.Header("Content-Disposition", fmt.Sprintf(`%s; filename="%s"`, disposition, filename))
	http.ServeContent(c.Writer, c.Request, filename, info.ModTime(), file)
}

func (h *ImageStudioHandler) ListTemplates(c *gin.Context) {
	userID, ok := imageStudioUserID(c)
	if !ok {
		return
	}
	keyword := c.Query("q")
	if strings.TrimSpace(keyword) == "" {
		keyword = c.Query("keyword")
	}
	var favorite *bool
	if raw := strings.TrimSpace(c.Query("favorite")); raw != "" {
		value := raw == "1" || strings.EqualFold(raw, "true")
		favorite = &value
	}
	items, err := h.service.ListTemplates(c.Request.Context(), userID, service.ImageStudioTemplateFilter{
		Keyword:  keyword,
		Tag:      c.Query("tag"),
		Sort:     c.Query("sort"),
		Favorite: favorite,
	})
	if err != nil {
		writeImageStudioError(c, err)
		return
	}
	response.Success(c, gin.H{"items": items})
}

type imageStudioTemplatePatchRequest struct {
	Name     *string                       `json:"name"`
	Prompt   *string                       `json:"prompt"`
	Tags     *[]string                     `json:"tags"`
	Params   *service.ImageStudioJobParams `json:"params"`
	Favorite *bool                         `json:"favorite"`
}

func (h *ImageStudioHandler) CreateTemplate(c *gin.Context) {
	userID, ok := imageStudioUserID(c)
	if !ok {
		return
	}
	var req service.ImageStudioTemplate
	if err := c.ShouldBindJSON(&req); err != nil {
		response.BadRequest(c, "请求体无效")
		return
	}
	tmpl, err := h.service.CreateTemplate(c.Request.Context(), userID, req)
	if err != nil {
		writeImageStudioError(c, err)
		return
	}
	response.Success(c, tmpl)
}

func (h *ImageStudioHandler) UpdateTemplate(c *gin.Context) {
	userID, ok := imageStudioUserID(c)
	if !ok {
		return
	}
	id, ok := parseImageStudioID(c, "id")
	if !ok {
		return
	}
	var req imageStudioTemplatePatchRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.BadRequest(c, "请求体无效")
		return
	}
	tmpl, err := h.service.UpdateTemplate(c.Request.Context(), userID, id, service.ImageStudioTemplatePatch{
		Name:     req.Name,
		Prompt:   req.Prompt,
		Tags:     req.Tags,
		Params:   req.Params,
		Favorite: req.Favorite,
	})
	if err != nil {
		writeImageStudioError(c, err)
		return
	}
	response.Success(c, tmpl)
}

func (h *ImageStudioHandler) DeleteTemplate(c *gin.Context) {
	userID, ok := imageStudioUserID(c)
	if !ok {
		return
	}
	id, ok := parseImageStudioID(c, "id")
	if !ok {
		return
	}
	if err := h.service.DeleteTemplate(c.Request.Context(), userID, id); err != nil {
		writeImageStudioError(c, err)
		return
	}
	response.Success(c, gin.H{"deleted": true})
}

func (h *ImageStudioHandler) UseTemplate(c *gin.Context) {
	userID, ok := imageStudioUserID(c)
	if !ok {
		return
	}
	id, ok := parseImageStudioID(c, "id")
	if !ok {
		return
	}
	tmpl, err := h.service.UseTemplate(c.Request.Context(), userID, id)
	if err != nil {
		writeImageStudioError(c, err)
		return
	}
	response.Success(c, tmpl)
}
