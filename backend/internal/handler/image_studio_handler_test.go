package handler

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	middleware2 "github.com/Wei-Shaw/sub2api/internal/server/middleware"
	"github.com/Wei-Shaw/sub2api/internal/service"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
)

type fakeImageStudioService struct {
	createJob           func(ctx context.Context, userID int64, req service.ImageStudioCreateJobRequest) (*service.ImageStudioJob, error)
	getJob              func(ctx context.Context, userID, id int64) (*service.ImageStudioJob, error)
	listJobs            func(ctx context.Context, userID int64, filter service.ImageStudioJobFilter) ([]*service.ImageStudioJob, int64, error)
	cancelJob           func(ctx context.Context, userID, id int64) (*service.ImageStudioJob, error)
	deleteJob           func(ctx context.Context, userID, id int64) error
	listAssets          func(ctx context.Context, userID int64, filter service.ImageStudioAssetFilter) ([]*service.ImageStudioAsset, int64, error)
	deleteAsset         func(ctx context.Context, userID, id int64) error
	getAssetForDownload func(ctx context.Context, userID, id int64) (*service.ImageStudioAsset, string, error)
	getJobInputFilePath func(ctx context.Context, userID, jobID int64, index int) (string, string, error)
	listTemplates       func(ctx context.Context, userID int64, filter service.ImageStudioTemplateFilter) ([]*service.ImageStudioTemplate, error)
	createTemplate      func(ctx context.Context, userID int64, tmpl service.ImageStudioTemplate) (*service.ImageStudioTemplate, error)
	updateTemplate      func(ctx context.Context, userID, id int64, patch service.ImageStudioTemplatePatch) (*service.ImageStudioTemplate, error)
	deleteTemplate      func(ctx context.Context, userID, id int64) error
	useTemplate         func(ctx context.Context, userID, id int64) (*service.ImageStudioTemplate, error)
}

func (f *fakeImageStudioService) CreateJob(ctx context.Context, userID int64, req service.ImageStudioCreateJobRequest) (*service.ImageStudioJob, error) {
	return f.createJob(ctx, userID, req)
}
func (f *fakeImageStudioService) GetJob(ctx context.Context, userID, id int64) (*service.ImageStudioJob, error) {
	return f.getJob(ctx, userID, id)
}
func (f *fakeImageStudioService) ListJobs(ctx context.Context, userID int64, filter service.ImageStudioJobFilter) ([]*service.ImageStudioJob, int64, error) {
	return f.listJobs(ctx, userID, filter)
}
func (f *fakeImageStudioService) CancelJob(ctx context.Context, userID, id int64) (*service.ImageStudioJob, error) {
	return f.cancelJob(ctx, userID, id)
}
func (f *fakeImageStudioService) DeleteJob(ctx context.Context, userID, id int64) error {
	return f.deleteJob(ctx, userID, id)
}
func (f *fakeImageStudioService) ListAssets(ctx context.Context, userID int64, filter service.ImageStudioAssetFilter) ([]*service.ImageStudioAsset, int64, error) {
	return f.listAssets(ctx, userID, filter)
}
func (f *fakeImageStudioService) DeleteAsset(ctx context.Context, userID, id int64) error {
	return f.deleteAsset(ctx, userID, id)
}
func (f *fakeImageStudioService) GetAssetForDownload(ctx context.Context, userID, id int64) (*service.ImageStudioAsset, string, error) {
	return f.getAssetForDownload(ctx, userID, id)
}
func (f *fakeImageStudioService) GetJobInputFilePath(ctx context.Context, userID, jobID int64, index int) (string, string, error) {
	return f.getJobInputFilePath(ctx, userID, jobID, index)
}
func (f *fakeImageStudioService) ListTemplates(ctx context.Context, userID int64, filter service.ImageStudioTemplateFilter) ([]*service.ImageStudioTemplate, error) {
	return f.listTemplates(ctx, userID, filter)
}
func (f *fakeImageStudioService) CreateTemplate(ctx context.Context, userID int64, tmpl service.ImageStudioTemplate) (*service.ImageStudioTemplate, error) {
	return f.createTemplate(ctx, userID, tmpl)
}
func (f *fakeImageStudioService) UpdateTemplate(ctx context.Context, userID, id int64, patch service.ImageStudioTemplatePatch) (*service.ImageStudioTemplate, error) {
	return f.updateTemplate(ctx, userID, id, patch)
}
func (f *fakeImageStudioService) DeleteTemplate(ctx context.Context, userID, id int64) error {
	return f.deleteTemplate(ctx, userID, id)
}
func (f *fakeImageStudioService) UseTemplate(ctx context.Context, userID, id int64) (*service.ImageStudioTemplate, error) {
	return f.useTemplate(ctx, userID, id)
}

func newImageStudioTestContext(method, target, body string) (*gin.Context, *httptest.ResponseRecorder) {
	gin.SetMode(gin.TestMode)
	recorder := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(recorder)
	c.Request = httptest.NewRequest(method, target, strings.NewReader(body))
	c.Request.Header.Set("Content-Type", "application/json")
	c.Request.RemoteAddr = "203.0.113.5:1234"
	c.Set(string(middleware2.ContextKeyUser), middleware2.AuthSubject{UserID: 42})
	return c, recorder
}

func decodeImageStudioEnvelope(t *testing.T, recorder *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	var envelope map[string]any
	require.NoError(t, json.Unmarshal(recorder.Body.Bytes(), &envelope))
	return envelope
}

func TestImageStudioHandlerCreateJobPassesUserAndClientIP(t *testing.T) {
	var gotUser int64
	var gotReq service.ImageStudioCreateJobRequest
	svc := &fakeImageStudioService{
		createJob: func(_ context.Context, userID int64, req service.ImageStudioCreateJobRequest) (*service.ImageStudioJob, error) {
			gotUser = userID
			gotReq = req
			return &service.ImageStudioJob{ID: 5, Status: service.ImageStudioStatusQueued, Model: req.Model, Prompt: req.Prompt}, nil
		},
	}
	h := NewImageStudioHandler(svc)
	c, recorder := newImageStudioTestContext(http.MethodPost, "/api/v1/image-studio/jobs", `{"api_key_id":9,"model":"gpt-image-2","prompt":"cat","aspect_ratio":"1:1","tier":"2K","upscale":"2k"}`)
	h.CreateJob(c)
	require.Equal(t, http.StatusOK, recorder.Code)
	require.Equal(t, int64(42), gotUser)
	require.Equal(t, int64(9), gotReq.APIKeyID)
	require.Equal(t, "cat", gotReq.Prompt)
	require.Equal(t, "203.0.113.5", gotReq.ClientIP)
	envelope := decodeImageStudioEnvelope(t, recorder)
	require.Equal(t, float64(0), envelope["code"])
	data := envelope["data"].(map[string]any)
	require.Equal(t, "queued", data["status"])

	// 非法请求体返回 400。
	c, recorder = newImageStudioTestContext(http.MethodPost, "/api/v1/image-studio/jobs", `{`)
	h.CreateJob(c)
	require.Equal(t, http.StatusBadRequest, recorder.Code)

	// 未登录返回 401。
	c, recorder = newImageStudioTestContext(http.MethodPost, "/api/v1/image-studio/jobs", `{}`)
	c.Set(string(middleware2.ContextKeyUser), nil)
	h.CreateJob(c)
	require.Equal(t, http.StatusUnauthorized, recorder.Code)
}

func TestImageStudioHandlerListJobsAndErrors(t *testing.T) {
	svc := &fakeImageStudioService{
		listJobs: func(_ context.Context, userID int64, filter service.ImageStudioJobFilter) ([]*service.ImageStudioJob, int64, error) {
			require.Equal(t, int64(42), userID)
			require.Equal(t, 2, filter.Page)
			require.Equal(t, 5, filter.PageSize)
			require.Equal(t, "succeeded", filter.Status)
			require.Equal(t, "cat", filter.Keyword)
			return []*service.ImageStudioJob{{ID: 1, Status: service.ImageStudioStatusSucceeded}}, 11, nil
		},
		getJob: func(_ context.Context, userID, id int64) (*service.ImageStudioJob, error) {
			return nil, service.ErrImageStudioJobNotFound
		},
		cancelJob: func(_ context.Context, userID, id int64) (*service.ImageStudioJob, error) {
			return &service.ImageStudioJob{ID: id, Status: service.ImageStudioStatusCanceled}, nil
		},
		deleteJob: func(_ context.Context, userID, id int64) error {
			if id == 99 {
				return service.ErrImageStudioJobActive
			}
			return nil
		},
	}
	h := NewImageStudioHandler(svc)

	c, recorder := newImageStudioTestContext(http.MethodGet, "/api/v1/image-studio/jobs?page=2&page_size=5&status=succeeded&q=cat", "")
	h.ListJobs(c)
	require.Equal(t, http.StatusOK, recorder.Code)
	data := decodeImageStudioEnvelope(t, recorder)["data"].(map[string]any)
	require.Equal(t, float64(11), data["total"])
	require.Equal(t, float64(2), data["page"])

	c, recorder = newImageStudioTestContext(http.MethodGet, "/api/v1/image-studio/jobs/404", "")
	c.Params = gin.Params{{Key: "id", Value: "404"}}
	h.GetJob(c)
	require.Equal(t, http.StatusNotFound, recorder.Code)
	require.Equal(t, float64(404), decodeImageStudioEnvelope(t, recorder)["code"])

	c, recorder = newImageStudioTestContext(http.MethodPost, "/api/v1/image-studio/jobs/7/cancel", "")
	c.Params = gin.Params{{Key: "id", Value: "7"}}
	h.CancelJob(c)
	require.Equal(t, http.StatusOK, recorder.Code)
	require.Equal(t, "canceled", decodeImageStudioEnvelope(t, recorder)["data"].(map[string]any)["status"])

	c, recorder = newImageStudioTestContext(http.MethodDelete, "/api/v1/image-studio/jobs/99", "")
	c.Params = gin.Params{{Key: "id", Value: "99"}}
	h.DeleteJob(c)
	require.Equal(t, http.StatusConflict, recorder.Code)

	c, recorder = newImageStudioTestContext(http.MethodGet, "/api/v1/image-studio/jobs/abc", "")
	c.Params = gin.Params{{Key: "id", Value: "abc"}}
	h.GetJob(c)
	require.Equal(t, http.StatusBadRequest, recorder.Code)
}

func TestImageStudioHandlerAssetFiles(t *testing.T) {
	dir := t.TempDir()
	assetPath := filepath.Join(dir, "out.png")
	require.NoError(t, os.WriteFile(assetPath, []byte("fake-png"), 0o600))
	inputPath := filepath.Join(dir, "in.webp")
	require.NoError(t, os.WriteFile(inputPath, []byte("fake-webp"), 0o600))

	svc := &fakeImageStudioService{
		getAssetForDownload: func(_ context.Context, userID, id int64) (*service.ImageStudioAsset, string, error) {
			require.Equal(t, int64(42), userID)
			return &service.ImageStudioAsset{ID: id, MimeType: "image/png", OutputFormat: "png"}, assetPath, nil
		},
		getJobInputFilePath: func(_ context.Context, userID, jobID int64, index int) (string, string, error) {
			require.Equal(t, int64(42), userID)
			require.Equal(t, int64(3), jobID)
			require.Equal(t, 0, index)
			return inputPath, "image/webp", nil
		},
		listAssets: func(_ context.Context, userID int64, filter service.ImageStudioAssetFilter) ([]*service.ImageStudioAsset, int64, error) {
			require.Equal(t, 16, filter.PageSize)
			require.Equal(t, "landscape", filter.Orientation)
			return []*service.ImageStudioAsset{{ID: 1, MimeType: "image/png", Width: 2048, Height: 1152}}, 1, nil
		},
		deleteAsset: func(_ context.Context, userID, id int64) error { return nil },
	}
	h := NewImageStudioHandler(svc)

	c, recorder := newImageStudioTestContext(http.MethodGet, "/api/v1/image-studio/assets/12/file?download=1", "")
	c.Params = gin.Params{{Key: "id", Value: "12"}}
	h.GetAssetFile(c)
	require.Equal(t, http.StatusOK, recorder.Code)
	require.Equal(t, "image/png", recorder.Header().Get("Content-Type"))
	require.Contains(t, recorder.Header().Get("Content-Disposition"), "attachment")
	require.Equal(t, "fake-png", recorder.Body.String())

	c, recorder = newImageStudioTestContext(http.MethodGet, "/api/v1/image-studio/jobs/3/inputs/0", "")
	c.Params = gin.Params{{Key: "id", Value: "3"}, {Key: "index", Value: "0"}}
	h.GetJobInputFile(c)
	require.Equal(t, http.StatusOK, recorder.Code)
	require.Equal(t, "image/webp", recorder.Header().Get("Content-Type"))
	require.Equal(t, "fake-webp", recorder.Body.String())

	c, recorder = newImageStudioTestContext(http.MethodGet, "/api/v1/image-studio/assets?orientation=landscape", "")
	h.ListAssets(c)
	require.Equal(t, http.StatusOK, recorder.Code)
	data := decodeImageStudioEnvelope(t, recorder)["data"].(map[string]any)
	require.Equal(t, float64(16), data["page_size"])
	items := data["items"].([]any)
	require.Len(t, items, 1)

	c, recorder = newImageStudioTestContext(http.MethodDelete, "/api/v1/image-studio/assets/5", "")
	c.Params = gin.Params{{Key: "id", Value: "5"}}
	h.DeleteAsset(c)
	require.Equal(t, http.StatusOK, recorder.Code)
}

func TestImageStudioHandlerTemplates(t *testing.T) {
	var created service.ImageStudioTemplate
	var patched service.ImageStudioTemplatePatch
	svc := &fakeImageStudioService{
		listTemplates: func(_ context.Context, userID int64, filter service.ImageStudioTemplateFilter) ([]*service.ImageStudioTemplate, error) {
			require.Equal(t, int64(42), userID)
			require.Equal(t, "精选", filter.Tag)
			require.Equal(t, "used", filter.Sort)
			require.NotNil(t, filter.Favorite)
			require.True(t, *filter.Favorite)
			return []*service.ImageStudioTemplate{{ID: 1, Name: "风景", Prompt: "山野"}}, nil
		},
		createTemplate: func(_ context.Context, userID int64, tmpl service.ImageStudioTemplate) (*service.ImageStudioTemplate, error) {
			created = tmpl
			tmpl.ID = 9
			return &tmpl, nil
		},
		updateTemplate: func(_ context.Context, userID, id int64, patch service.ImageStudioTemplatePatch) (*service.ImageStudioTemplate, error) {
			patched = patch
			return &service.ImageStudioTemplate{ID: id, Name: "新名字"}, nil
		},
		deleteTemplate: func(_ context.Context, userID, id int64) error { return nil },
		useTemplate: func(_ context.Context, userID, id int64) (*service.ImageStudioTemplate, error) {
			return &service.ImageStudioTemplate{ID: id, UseCount: 3}, nil
		},
	}
	h := NewImageStudioHandler(svc)

	body := `{"name":"风景","prompt":"山野","tags":["风景"],"params":{"model":"gpt-image-2","aspect_ratio":"16:9","tier":"2K"}}`
	c, recorder := newImageStudioTestContext(http.MethodPost, "/api/v1/image-studio/templates", body)
	h.CreateTemplate(c)
	require.Equal(t, http.StatusOK, recorder.Code)
	require.Equal(t, "风景", created.Name)
	require.Equal(t, "2K", created.Params.Tier)

	c, recorder = newImageStudioTestContext(http.MethodGet, "/api/v1/image-studio/templates?tag=精选&sort=used&favorite=1", "")
	h.ListTemplates(c)
	require.Equal(t, http.StatusOK, recorder.Code)
	items := decodeImageStudioEnvelope(t, recorder)["data"].(map[string]any)["items"].([]any)
	require.Len(t, items, 1)

	c, recorder = newImageStudioTestContext(http.MethodPatch, "/api/v1/image-studio/templates/9", `{"favorite":true,"tags":["精选"]}`)
	c.Params = gin.Params{{Key: "id", Value: "9"}}
	h.UpdateTemplate(c)
	require.Equal(t, http.StatusOK, recorder.Code)
	require.NotNil(t, patched.Favorite)
	require.True(t, *patched.Favorite)
	require.Len(t, *patched.Tags, 1)

	c, recorder = newImageStudioTestContext(http.MethodPost, "/api/v1/image-studio/templates/9/use", "")
	c.Params = gin.Params{{Key: "id", Value: "9"}}
	h.UseTemplate(c)
	require.Equal(t, http.StatusOK, recorder.Code)
	require.Equal(t, float64(3), decodeImageStudioEnvelope(t, recorder)["data"].(map[string]any)["use_count"])

	c, recorder = newImageStudioTestContext(http.MethodDelete, "/api/v1/image-studio/templates/9", "")
	c.Params = gin.Params{{Key: "id", Value: "9"}}
	h.DeleteTemplate(c)
	require.Equal(t, http.StatusOK, recorder.Code)
}
