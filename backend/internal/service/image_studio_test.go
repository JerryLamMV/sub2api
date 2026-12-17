package service

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"net/http"
	"os"
	"sort"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Wei-Shaw/sub2api/internal/config"
	"github.com/stretchr/testify/require"
	"golang.org/x/image/draw"
)

func testImageStudioPNG(t *testing.T, width, height int) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, width, height))
	draw.Draw(img, img.Bounds(), &image.Uniform{C: color.RGBA{R: 120, G: 200, B: 80, A: 255}}, image.Point{}, draw.Src)
	var buf bytes.Buffer
	require.NoError(t, png.Encode(&buf, img))
	return buf.Bytes()
}

func testImageStudioDataURL(t *testing.T, width, height int) string {
	t.Helper()
	data := testImageStudioPNG(t, width, height)
	return "data:image/png;base64," + base64.StdEncoding.EncodeToString(data)
}

func TestImageStudioSizeTableMatchesBillingTiers(t *testing.T) {
	for aspect, tiers := range imageStudioSizeTable {
		for tier, size := range tiers {
			require.Equal(t, aspect, imageStudioSizeAspect[size], "size %s aspect mismatch", size)
			classified, ok := ClassifyImageBillingTier(size)
			require.True(t, ok, "size %s should be classifiable", size)
			require.Equal(t, tier, classified, "size %s should bill as %s", size, tier)
			width, height, parsed := parseImageStudioSize(size)
			require.True(t, parsed)
			require.Greater(t, width, 0)
			require.Greater(t, height, 0)
		}
	}
	require.Equal(t, "2048x2048", mustNormalizeImageStudioSize(t, "1:1", "2K"))
	require.Equal(t, "2880x2880", mustNormalizeImageStudioSize(t, "1:1", "4K"))
	require.Equal(t, "", mustNormalizeImageStudioSize(t, "16:9", "1K"))
}

func mustNormalizeImageStudioSize(t *testing.T, aspect, tier string) string {
	t.Helper()
	size, _ := NormalizeImageStudioSize(aspect, tier)
	return size
}

func TestNormalizeImageStudioJobRequest(t *testing.T) {
	model, prompt, mode, params, err := NormalizeImageStudioJobRequest(ImageStudioCreateJobRequest{
		Mode:                  "generate",
		Model:                 "gpt-image-2.6-flare",
		Prompt:                "  draw a cat  ",
		Count:                 2,
		AspectRatio:           "9:16",
		Tier:                  "4k",
		Quality:               "XHIGH",
		BackgroundTransparent: true,
		OutputFormat:          "WEBP",
		Style:                 "cinematic",
		Upscale:               "4K",
	})
	require.NoError(t, err)
	require.Equal(t, "gpt-image-2.6-flare", model)
	require.Equal(t, "draw a cat", prompt)
	require.Equal(t, ImageStudioModeGenerate, mode)
	require.Equal(t, "2160x3840", params.Size)
	require.Equal(t, "4K", params.Tier)
	require.Equal(t, "9:16", params.AspectRatio)
	require.Equal(t, "xhigh", params.Quality)
	require.Equal(t, 2, params.Count)
	require.True(t, params.BackgroundTransparent)
	require.Equal(t, "webp", params.OutputFormat)
	require.Equal(t, ImageStudioUpscale4K, params.Upscale)

	// 2.5 之前的模型把 xhigh/max 归一化为 high；auto 质量不落库。
	_, _, _, params, err = NormalizeImageStudioJobRequest(ImageStudioCreateJobRequest{
		Model: "gpt-image-2", Prompt: "cat", AspectRatio: "1:1", Tier: "1K", Quality: "max",
	})
	require.NoError(t, err)
	require.Equal(t, "1024x1024", params.Size)
	require.Equal(t, "high", params.Quality)
	_, _, _, params, err = NormalizeImageStudioJobRequest(ImageStudioCreateJobRequest{
		Model: "gpt-image-2", Prompt: "cat", Quality: "auto",
	})
	require.NoError(t, err)
	require.Equal(t, "", params.Quality)

	// 非 gpt-image 模型不保留高级规格，但保留提示词与风格。
	_, _, _, params, err = NormalizeImageStudioJobRequest(ImageStudioCreateJobRequest{
		Model: "flux-pro", Prompt: "cat", Count: 1, AspectRatio: "1:1", Tier: "2K",
		Quality: "high", BackgroundTransparent: true, OutputFormat: "webp", Style: "soft light",
	})
	require.NoError(t, err)
	require.Equal(t, "", params.Size)
	require.Equal(t, "", params.Quality)
	require.False(t, params.BackgroundTransparent)
	require.Equal(t, "", params.OutputFormat)
	require.Equal(t, "soft light", params.Style)

	// 参考图存在但未指定 mode 时自动进入编辑模式。
	_, _, mode, _, err = NormalizeImageStudioJobRequest(ImageStudioCreateJobRequest{
		Model: "gpt-image-2", Prompt: "edit", InputImages: []string{"data:image/png;base64,AA=="},
	})
	require.NoError(t, err)
	require.Equal(t, ImageStudioModeEdit, mode)

	// 校验错误场景。
	_, _, _, _, err = NormalizeImageStudioJobRequest(ImageStudioCreateJobRequest{Model: "gpt-image-2", Prompt: "  "})
	require.Error(t, err)
	_, _, _, _, err = NormalizeImageStudioJobRequest(ImageStudioCreateJobRequest{Model: "", Prompt: "cat"})
	require.Error(t, err)
	_, _, _, _, err = NormalizeImageStudioJobRequest(ImageStudioCreateJobRequest{
		Model: "gpt-image-2", Prompt: "cat", AspectRatio: "1:1", Size: "1536x1024",
	})
	require.Error(t, err, "sizes outside the table must be rejected")
	_, _, _, _, err = NormalizeImageStudioJobRequest(ImageStudioCreateJobRequest{
		Model: "gpt-image-2", Prompt: "cat", Mode: ImageStudioModeEdit,
	})
	require.Error(t, err)
	_, _, _, _, err = NormalizeImageStudioJobRequest(ImageStudioCreateJobRequest{
		Model: "gpt-image-2", Prompt: "cat", Count: 99,
	})
	require.Error(t, err)
}

func TestBuildImageStudioGatewayPayload(t *testing.T) {
	job := &ImageStudioJob{
		Model:  "gpt-image-2",
		Prompt: "cat",
		Params: ImageStudioJobParams{
			Count: 2, Size: "2048x2048", Quality: "high", BackgroundTransparent: true,
			OutputFormat: "webp", Style: "cinematic", Upscale: "2k",
		},
	}
	payload := BuildImageStudioGatewayPayload(job)
	require.Equal(t, "cat\n\ncinematic", payload["prompt"])
	require.Equal(t, 2, payload["n"])
	require.Equal(t, "b64_json", payload["response_format"])
	require.Equal(t, "2048x2048", payload["size"])
	require.Equal(t, "high", payload["quality"])
	require.Equal(t, "transparent", payload["background"])
	require.Equal(t, "webp", payload["output_format"])
	require.NotContains(t, payload, "upscale")

	job = &ImageStudioJob{
		Model:  "flux-pro",
		Prompt: "cat",
		Params: ImageStudioJobParams{Count: 1, Size: "2048x2048", Quality: "high", OutputFormat: "webp", Style: "soft"},
	}
	payload = BuildImageStudioGatewayPayload(job)
	require.Equal(t, map[string]any{
		"model":  "flux-pro",
		"prompt": "cat\n\nsoft",
		"n":      1,
	}, payload)

	job = &ImageStudioJob{
		Model:  "gpt-image-2",
		Prompt: "cat",
		Params: ImageStudioJobParams{Count: 1, Size: "auto", Quality: "auto"},
	}
	payload = BuildImageStudioGatewayPayload(job)
	require.NotContains(t, payload, "size")
	require.NotContains(t, payload, "quality")
}

func TestImageStudioTemplateNormalization(t *testing.T) {
	tmpl := &ImageStudioTemplate{
		Name:   "  ",
		Prompt: "  sunset photo ",
		Tags:   []string{" photo ", "Photo", "", "sunset"},
		Params: ImageStudioJobParams{
			Model: "gpt-image-2", Count: 0, AspectRatio: "1:1", Tier: "2K", Quality: "auto", OutputFormat: "jpg",
		},
	}
	require.NoError(t, normalizeImageStudioTemplate(tmpl))
	require.Equal(t, "未命名模板", tmpl.Name)
	require.Equal(t, "sunset photo", tmpl.Prompt)
	require.Equal(t, []string{"photo", "sunset"}, tmpl.Tags)
	require.Equal(t, 1, tmpl.Params.Count)
	require.Equal(t, "2048x2048", tmpl.Params.Size)
	require.Equal(t, "", tmpl.Params.Quality)
	require.Equal(t, "jpeg", tmpl.Params.OutputFormat)

	tmpl = &ImageStudioTemplate{Name: "bad", Prompt: ""}
	require.Error(t, normalizeImageStudioTemplate(tmpl))
}

func TestPrepareImageStudioInputs(t *testing.T) {
	cfg := &config.Config{ImageStudio: config.ImageStudioConfig{
		StorageDir:             t.TempDir(),
		MaxReferenceImages:     2,
		MaxReferenceBytes:      1024 * 1024,
		MaxTotalReferenceBytes: 2 * 1024 * 1024,
	}}
	svc := NewImageStudioService(&fakeImageStudioRepo{}, &fakeImageStudioKeyLoader{}, cfg)
	inputs, err := svc.prepareImageStudioInputs([]string{
		testImageStudioDataURL(t, 4, 4),
	})
	require.NoError(t, err)
	require.Len(t, inputs, 1)
	require.Equal(t, "image/png", inputs[0].mimeType)

	_, err = svc.prepareImageStudioInputs([]string{
		testImageStudioDataURL(t, 4, 4), testImageStudioDataURL(t, 4, 4), testImageStudioDataURL(t, 4, 4),
	})
	require.Error(t, err)

	_, err = svc.prepareImageStudioInputs([]string{"data:text/plain;base64,aGk="})
	require.Error(t, err)
	_, err = svc.prepareImageStudioInputs([]string{"not-a-data-url"})
	require.Error(t, err)

	tinyCfg := &config.Config{ImageStudio: config.ImageStudioConfig{StorageDir: t.TempDir(), MaxReferenceBytes: 8}}
	tinySvc := NewImageStudioService(&fakeImageStudioRepo{}, &fakeImageStudioKeyLoader{}, tinyCfg)
	_, err = tinySvc.prepareImageStudioInputs([]string{testImageStudioDataURL(t, 4, 4)})
	require.Error(t, err)
}

func TestImageStudioUpscaleTargets(t *testing.T) {
	width, height, needed := imageStudioUpscaleTarget(ImageStudioJobParams{AspectRatio: "1:1", Upscale: "2k"}, 64, 64)
	require.True(t, needed)
	require.Equal(t, 2048, width)
	require.Equal(t, 2048, height)

	width, height, needed = imageStudioUpscaleTarget(ImageStudioJobParams{AspectRatio: "16:9", Upscale: "4k"}, 640, 360)
	require.True(t, needed)
	require.Equal(t, 3840, width)
	require.Equal(t, 2160, height)

	width, height, needed = imageStudioUpscaleTarget(ImageStudioJobParams{Size: "1024x1024", Upscale: "4k"}, 512, 512)
	require.True(t, needed)
	require.Equal(t, 2880, width)
	require.Equal(t, 2880, height)

	width, height, needed = imageStudioUpscaleTarget(ImageStudioJobParams{Upscale: "2k"}, 100, 50)
	require.True(t, needed)
	require.Equal(t, 2048, width)
	require.Equal(t, 1024, height)

	_, _, needed = imageStudioUpscaleTarget(ImageStudioJobParams{AspectRatio: "1:1", Upscale: "2k"}, 2048, 2048)
	require.False(t, needed)
	_, _, needed = imageStudioUpscaleTarget(ImageStudioJobParams{AspectRatio: "1:1", Upscale: ""}, 64, 64)
	require.False(t, needed)
}

func TestResizeImageStudioBytes(t *testing.T) {
	source := testImageStudioPNG(t, 8, 8)
	resized, mimeType, width, height, err := resizeImageStudioBytes(source, 32, 24)
	require.NoError(t, err)
	require.Equal(t, "image/png", mimeType)
	require.Equal(t, 32, width)
	require.Equal(t, 24, height)
	cfg, _, err := image.DecodeConfig(bytes.NewReader(resized))
	require.NoError(t, err)
	require.Equal(t, 32, cfg.Width)
	require.Equal(t, 24, cfg.Height)
	_, _, _, _, err = resizeImageStudioBytes([]byte("not-image"), 10, 10)
	require.Error(t, err)
}

func TestImageStudioServiceWorkflow(t *testing.T) {
	repo := newFakeImageStudioRepo()
	loader := &fakeImageStudioKeyLoader{keys: map[int64]*APIKey{
		11: {
			ID: 11, UserID: 7, Key: "sk-test-key", Name: "studio key", Status: StatusActive,
			GroupID: studioPtrInt64(3),
			Group:   &Group{ID: 3, Platform: PlatformOpenAI, AllowImageGeneration: true},
			User:    &User{ID: 7},
		},
	}}
	storageDir := t.TempDir()
	cfg := &config.Config{ImageStudio: config.ImageStudioConfig{
		StorageDir: storageDir, Workers: 0, MaxQueuedPerUser: 5,
	}}
	svc := NewImageStudioService(repo, loader, cfg)

	fallbackPNG := testImageStudioPNG(t, 8, 8)
	var capturedBody []byte
	var capturedHeader http.Header
	var capturedRemote string
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := ioReadAll(r.Body)
		capturedBody = body
		capturedHeader = r.Header.Clone()
		capturedRemote = r.RemoteAddr
		if strings.Contains(r.URL.Path, "/edits") {
			require.Contains(t, r.Header.Get("Content-Type"), "multipart/form-data")
			require.Contains(t, string(body), `name="image[]"`)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(fmt.Sprintf(`{"data":[{"b64_json":%q,"size":"8x8"}]}`,
			base64.StdEncoding.EncodeToString(fallbackPNG))))
	})
	svc.SetExecutionHandler(handler)

	job, err := svc.CreateJob(context.Background(), 7, ImageStudioCreateJobRequest{
		APIKeyID: 11, Model: "gpt-image-2", Prompt: "draw a cat", Count: 1,
		AspectRatio: "1:1", Tier: "1K", Quality: "high", OutputFormat: "png", Style: "cinematic",
		ClientIP: "203.0.113.9",
	})
	require.NoError(t, err)
	require.Equal(t, ImageStudioStatusQueued, job.Status)
	require.Equal(t, "1024x1024", job.Params.Size)
	require.Equal(t, "cinematic", job.Params.Style)

	// 领取任务并同步执行（不启动后台 worker）。
	claimed, err := repo.ClaimNextQueuedJob(context.Background(), svc.owner, time.Now().Add(time.Minute))
	require.NoError(t, err)
	require.NotNil(t, claimed)
	require.Equal(t, ImageStudioStatusRunning, claimed.Status)

	svc.processJob(context.Background(), claimed)

	require.Contains(t, string(capturedBody), `"prompt":"draw a cat\n\ncinematic"`)
	require.Contains(t, string(capturedBody), `"size":"1024x1024"`)
	require.Contains(t, string(capturedBody), `"quality":"high"`)
	require.Contains(t, string(capturedBody), `"response_format":"b64_json"`)
	require.Equal(t, "Bearer sk-test-key", capturedHeader.Get("Authorization"))
	require.Equal(t, "203.0.113.9:0", capturedRemote)

	stored, err := svc.GetJob(context.Background(), 7, job.ID)
	require.NoError(t, err)
	require.Equal(t, ImageStudioStatusSucceeded, stored.Status)
	require.NotEmpty(t, stored.Assets)
	asset := stored.Assets[0]
	require.Equal(t, 8, asset.Width)
	require.Equal(t, 8, asset.Height)
	require.Equal(t, "image/png", asset.MimeType)
	require.FileExists(t, joinStorage(storageDir, asset.FileName))

	assets, total, err := svc.ListAssets(context.Background(), 7, ImageStudioAssetFilter{Page: 1, PageSize: 16})
	require.NoError(t, err)
	require.Equal(t, int64(1), total)
	require.Len(t, assets, 1)
	require.Equal(t, "draw a cat", assets[0].JobPrompt)

	// 删除任务同时清理磁盘文件。
	require.NoError(t, svc.DeleteJob(context.Background(), 7, job.ID))
	_, err = os.Stat(joinStorage(storageDir, asset.FileName))
	require.True(t, os.IsNotExist(err))
	_, err = svc.GetJob(context.Background(), 7, job.ID)
	require.ErrorIs(t, err, ErrImageStudioJobNotFound)
}

func TestImageStudioWorkerFailureAndEditMode(t *testing.T) {
	repo := newFakeImageStudioRepo()
	loader := &fakeImageStudioKeyLoader{keys: map[int64]*APIKey{
		11: {
			ID: 11, UserID: 7, Key: "sk-test-key", Name: "studio key", Status: StatusActive,
			GroupID: studioPtrInt64(3),
			Group:   &Group{ID: 3, Platform: PlatformOpenAI, AllowImageGeneration: true},
			User:    &User{ID: 7},
		},
	}}
	cfg := &config.Config{ImageStudio: config.ImageStudioConfig{StorageDir: t.TempDir(), Workers: 0}}
	svc := NewImageStudioService(repo, loader, cfg)

	svc.SetExecutionHandler(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"error":{"message":"Image generation is not enabled for this group"}}`))
	}))
	job, err := svc.CreateJob(context.Background(), 7, ImageStudioCreateJobRequest{
		APIKeyID: 11, Model: "gpt-image-2", Prompt: "draw",
	})
	require.NoError(t, err)
	claimed, err := repo.ClaimNextQueuedJob(context.Background(), svc.owner, time.Now().Add(time.Minute))
	require.NoError(t, err)
	svc.processJob(context.Background(), claimed)
	stored, err := svc.GetJob(context.Background(), 7, job.ID)
	require.NoError(t, err)
	require.Equal(t, ImageStudioStatusFailed, stored.Status)
	require.Contains(t, stored.ErrorMessage, "Image generation is not enabled")

	// 图生图：参考图落盘并发送 multipart 请求。
	input := testImageStudioDataURL(t, 4, 4)
	editJob, err := svc.CreateJob(context.Background(), 7, ImageStudioCreateJobRequest{
		APIKeyID: 11, Model: "gpt-image-2", Prompt: "make it blue", Mode: ImageStudioModeEdit,
		InputImages: []string{input},
	})
	require.NoError(t, err)
	require.Len(t, editJob.InputFiles, 1)
	require.FileExists(t, joinStorage(svc.storageDir, editJob.InputFiles[0].FileName))

	seenMultipart := false
	pngData := testImageStudioPNG(t, 6, 6)
	svc.SetExecutionHandler(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		require.Equal(t, "/v1/images/edits", r.URL.Path)
		seenMultipart = strings.Contains(r.Header.Get("Content-Type"), "multipart/form-data")
		body, _ := ioReadAll(r.Body)
		require.Contains(t, string(body), `name="image[]"`)
		_, _ = w.Write([]byte(fmt.Sprintf(`{"data":[{"b64_json":%q}]}`, base64.StdEncoding.EncodeToString(pngData))))
	}))
	claimed, err = repo.ClaimNextQueuedJob(context.Background(), svc.owner, time.Now().Add(time.Minute))
	require.NoError(t, err)
	svc.processJob(context.Background(), claimed)
	require.True(t, seenMultipart)
	stored, err = svc.GetJob(context.Background(), 7, editJob.ID)
	require.NoError(t, err)
	require.Equal(t, ImageStudioStatusSucceeded, stored.Status)
	require.Equal(t, ImageStudioModeEdit, stored.Mode)
}

func TestImageStudioTemplatesCRUDAndCancel(t *testing.T) {
	repo := newFakeImageStudioRepo()
	loader := &fakeImageStudioKeyLoader{keys: map[int64]*APIKey{
		11: {
			ID: 11, UserID: 7, Key: "sk-test-key", Name: "studio key", Status: StatusActive,
			GroupID: studioPtrInt64(3),
			Group:   &Group{ID: 3, Platform: PlatformOpenAI, AllowImageGeneration: true},
			User:    &User{ID: 7},
		},
	}}
	svc := NewImageStudioService(repo, loader, &config.Config{ImageStudio: config.ImageStudioConfig{StorageDir: t.TempDir()}})

	tmpl, err := svc.CreateTemplate(context.Background(), 7, ImageStudioTemplate{
		Name: " 风景 ", Prompt: "山野", Tags: []string{"风景"},
		Params: ImageStudioJobParams{Model: "gpt-image-2", AspectRatio: "16:9", Tier: "2K"},
	})
	require.NoError(t, err)
	require.Equal(t, "风景", tmpl.Name)
	require.Equal(t, "2048x1152", tmpl.Params.Size)

	updated, err := svc.UpdateTemplate(context.Background(), 7, tmpl.ID, ImageStudioTemplatePatch{
		Favorite: studioPtrBool(true), Tags: &[]string{"精选"},
	})
	require.NoError(t, err)
	require.True(t, updated.Favorite)
	require.Equal(t, []string{"精选"}, updated.Tags)

	used, err := svc.UseTemplate(context.Background(), 7, tmpl.ID)
	require.NoError(t, err)
	require.Equal(t, 1, used.UseCount)
	require.NotNil(t, used.LastUsedAt)

	list, err := svc.ListTemplates(context.Background(), 7, ImageStudioTemplateFilter{Favorite: studioPtrBool(true), Sort: "used"})
	require.NoError(t, err)
	require.Len(t, list, 1)
	empty, err := svc.ListTemplates(context.Background(), 7, ImageStudioTemplateFilter{Tag: "不存在"})
	require.NoError(t, err)
	require.Empty(t, empty)

	require.ErrorIs(t, svc.DeleteTemplate(context.Background(), 8, tmpl.ID), ErrImageStudioTemplateNotFound)
	require.NoError(t, svc.DeleteTemplate(context.Background(), 7, tmpl.ID))

	// 排队任务取消。
	job, err := svc.CreateJob(context.Background(), 7, ImageStudioCreateJobRequest{APIKeyID: 11, Model: "gpt-image-2", Prompt: "cat"})
	require.NoError(t, err)
	canceled, err := svc.CancelJob(context.Background(), 7, job.ID)
	require.NoError(t, err)
	require.Equal(t, ImageStudioStatusCanceled, canceled.Status)
	require.ErrorIs(t, svc.DeleteJob(context.Background(), 8, job.ID), ErrImageStudioJobNotFound)
}

func TestImageStudioCreateJobRejectsForeignKeyAndDisabledGroup(t *testing.T) {
	repo := newFakeImageStudioRepo()
	loader := &fakeImageStudioKeyLoader{keys: map[int64]*APIKey{
		11: {
			ID: 11, UserID: 7, Key: "sk-test-key", Name: "studio key", Status: StatusActive,
			GroupID: studioPtrInt64(3),
			Group:   &Group{ID: 3, Platform: PlatformOpenAI, AllowImageGeneration: false},
			User:    &User{ID: 7},
		},
	}}
	svc := NewImageStudioService(repo, loader, &config.Config{ImageStudio: config.ImageStudioConfig{StorageDir: t.TempDir()}})
	_, err := svc.CreateJob(context.Background(), 8, ImageStudioCreateJobRequest{APIKeyID: 11, Model: "gpt-image-2", Prompt: "cat"})
	require.ErrorIs(t, err, errImageStudioAPIKeyNotOwned)
	_, err = svc.CreateJob(context.Background(), 7, ImageStudioCreateJobRequest{APIKeyID: 11, Model: "gpt-image-2", Prompt: "cat"})
	require.Error(t, err)
	require.Contains(t, err.Error(), ImageGenerationPermissionMessage())
}

func studioPtrInt64(value int64) *int64 { return &value }
func studioPtrBool(value bool) *bool    { return &value }

func joinStorage(root, rel string) string {
	return root + string(os.PathSeparator) + strings.ReplaceAll(rel, "/", string(os.PathSeparator))
}

func ioReadAll(body interface{ Read([]byte) (int, error) }) ([]byte, error) {
	var buf bytes.Buffer
	_, err := buf.ReadFrom(body)
	return buf.Bytes(), err
}

type fakeImageStudioKeyLoader struct {
	mu   sync.Mutex
	keys map[int64]*APIKey
}

func (f *fakeImageStudioKeyLoader) GetByID(_ context.Context, id int64) (*APIKey, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	key, ok := f.keys[id]
	if !ok {
		return nil, errors.New("not found")
	}
	clone := *key
	return &clone, nil
}

// fakeImageStudioRepo 是测试用的内存实现，覆盖服务层需要的行为。
type fakeImageStudioRepo struct {
	mu             sync.Mutex
	nextJobID      int64
	nextAssetID    int64
	nextTemplateID int64
	jobs           map[int64]*ImageStudioJob
	assets         map[int64]*ImageStudioAsset
	templates      map[int64]*ImageStudioTemplate
}

func newFakeImageStudioRepo() *fakeImageStudioRepo {
	return &fakeImageStudioRepo{
		jobs:      make(map[int64]*ImageStudioJob),
		assets:    make(map[int64]*ImageStudioAsset),
		templates: make(map[int64]*ImageStudioTemplate),
	}
}

func (r *fakeImageStudioRepo) cloneJob(job *ImageStudioJob) *ImageStudioJob {
	clone := *job
	clone.InputFiles = append([]ImageStudioInputFile{}, job.InputFiles...)
	clone.Assets = []ImageStudioAsset{}
	for _, asset := range r.assets {
		if asset.JobID == job.ID {
			clone.Assets = append(clone.Assets, *asset)
		}
	}
	sort.Slice(clone.Assets, func(i, j int) bool { return clone.Assets[i].Index < clone.Assets[j].Index })
	return &clone
}

func (r *fakeImageStudioRepo) CreateJob(_ context.Context, job *ImageStudioJob) (*ImageStudioJob, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.nextJobID++
	stored := *job
	stored.ID = r.nextJobID
	stored.Status = ImageStudioStatusQueued
	stored.CreatedAt = time.Now().UTC()
	stored.UpdatedAt = stored.CreatedAt
	r.jobs[stored.ID] = &stored
	return r.cloneJob(&stored), nil
}

func (r *fakeImageStudioRepo) GetJob(_ context.Context, userID, id int64) (*ImageStudioJob, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	job, ok := r.jobs[id]
	if !ok || job.UserID != userID {
		return nil, ErrImageStudioJobNotFound
	}
	return r.cloneJob(job), nil
}

func (r *fakeImageStudioRepo) ListJobs(_ context.Context, userID int64, filter ImageStudioJobFilter) ([]*ImageStudioJob, int64, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	var all []*ImageStudioJob
	for _, job := range r.jobs {
		if job.UserID != userID {
			continue
		}
		if filter.Status != "" && job.Status != filter.Status {
			continue
		}
		if filter.Keyword != "" && !strings.Contains(strings.ToLower(job.Prompt), strings.ToLower(filter.Keyword)) &&
			!strings.Contains(strings.ToLower(job.Model), strings.ToLower(filter.Keyword)) {
			continue
		}
		all = append(all, r.cloneJob(job))
	}
	sort.Slice(all, func(i, j int) bool { return all[i].ID > all[j].ID })
	total := int64(len(all))
	start := (filter.Page - 1) * filter.PageSize
	if start < 0 {
		start = 0
	}
	if start >= len(all) {
		return []*ImageStudioJob{}, total, nil
	}
	end := start + filter.PageSize
	if end > len(all) {
		end = len(all)
	}
	return all[start:end], total, nil
}

func (r *fakeImageStudioRepo) CountActiveJobs(_ context.Context, userID int64) (int64, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	var count int64
	for _, job := range r.jobs {
		if job.UserID == userID && (job.Status == ImageStudioStatusQueued || job.Status == ImageStudioStatusRunning) {
			count++
		}
	}
	return count, nil
}

func (r *fakeImageStudioRepo) ClaimNextQueuedJob(_ context.Context, owner string, leaseUntil time.Time) (*ImageStudioJob, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	var candidates []*ImageStudioJob
	for _, job := range r.jobs {
		if job.Status == ImageStudioStatusQueued {
			candidates = append(candidates, job)
		}
	}
	if len(candidates) == 0 {
		return nil, nil
	}
	sort.Slice(candidates, func(i, j int) bool { return candidates[i].ID < candidates[j].ID })
	job := candidates[0]
	job.Status = ImageStudioStatusRunning
	job.QueueOwner = owner
	job.QueueLeaseTill = leaseUntil.Unix()
	job.Attempts++
	now := time.Now().UTC()
	if job.StartedAt == nil {
		job.StartedAt = &now
	}
	job.UpdatedAt = now
	return r.cloneJob(job), nil
}

func (r *fakeImageStudioRepo) RenewJobLease(_ context.Context, jobID int64, owner string, leaseUntil time.Time) (bool, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	job, ok := r.jobs[jobID]
	if !ok || job.Status != ImageStudioStatusRunning || job.QueueOwner != owner {
		return false, nil
	}
	job.QueueLeaseTill = leaseUntil.Unix()
	return true, nil
}

func (r *fakeImageStudioRepo) CompleteJob(_ context.Context, jobID int64, owner string, completion ImageStudioJobCompletion) (bool, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	job, ok := r.jobs[jobID]
	if !ok || job.Status != ImageStudioStatusRunning || job.QueueOwner != owner {
		return false, nil
	}
	job.Status = completion.Status
	job.ErrorMessage = completion.ErrorMessage
	job.Warning = completion.Warning
	job.DurationMS = completion.DurationMS
	now := time.Now().UTC()
	job.FinishedAt = &now
	job.UpdatedAt = now
	job.QueueOwner = ""
	job.QueueLeaseTill = 0
	return true, nil
}

func (r *fakeImageStudioRepo) MarkStaleRunningFailed(_ context.Context, now time.Time, message string) (int64, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	var count int64
	for _, job := range r.jobs {
		if job.Status == ImageStudioStatusRunning && job.QueueLeaseTill > 0 && job.QueueLeaseTill < now.Unix() {
			job.Status = ImageStudioStatusFailed
			job.ErrorMessage = message
			count++
		}
	}
	return count, nil
}

func (r *fakeImageStudioRepo) CancelJob(_ context.Context, userID, id int64) (*ImageStudioJob, bool, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	job, ok := r.jobs[id]
	if !ok || job.UserID != userID || (job.Status != ImageStudioStatusQueued && job.Status != ImageStudioStatusRunning) {
		return nil, false, nil
	}
	job.Status = ImageStudioStatusCanceled
	now := time.Now().UTC()
	job.FinishedAt = &now
	job.UpdatedAt = now
	job.QueueOwner = ""
	job.QueueLeaseTill = 0
	return r.cloneJob(job), true, nil
}

func (r *fakeImageStudioRepo) DeleteJob(_ context.Context, userID, id int64) (bool, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	job, ok := r.jobs[id]
	if !ok || job.UserID != userID {
		return false, nil
	}
	if job.Status == ImageStudioStatusQueued || job.Status == ImageStudioStatusRunning {
		return false, nil
	}
	delete(r.jobs, id)
	for assetID, asset := range r.assets {
		if asset.JobID == id {
			delete(r.assets, assetID)
		}
	}
	return true, nil
}

func (r *fakeImageStudioRepo) InsertAssets(_ context.Context, jobID, userID int64, assets []ImageStudioAsset) ([]ImageStudioAsset, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := make([]ImageStudioAsset, 0, len(assets))
	for _, asset := range assets {
		r.nextAssetID++
		asset.ID = r.nextAssetID
		asset.JobID = jobID
		asset.UserID = userID
		asset.CreatedAt = time.Now().UTC()
		stored := asset
		r.assets[asset.ID] = &stored
		out = append(out, asset)
	}
	return out, nil
}

func (r *fakeImageStudioRepo) GetAsset(_ context.Context, userID, id int64) (*ImageStudioAsset, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	asset, ok := r.assets[id]
	if !ok || asset.UserID != userID {
		return nil, ErrImageStudioAssetNotFound
	}
	clone := *asset
	return &clone, nil
}

func (r *fakeImageStudioRepo) ListAssets(_ context.Context, userID int64, filter ImageStudioAssetFilter) ([]*ImageStudioAsset, int64, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	var all []*ImageStudioAsset
	for _, asset := range r.assets {
		job, ok := r.jobs[asset.JobID]
		if !ok || asset.UserID != userID || job.Status != ImageStudioStatusSucceeded {
			continue
		}
		clone := *asset
		clone.JobPrompt = job.Prompt
		clone.JobModel = job.Model
		clone.JobMode = job.Mode
		clone.JobStatus = job.Status
		all = append(all, &clone)
	}
	total := int64(len(all))
	return all, total, nil
}

func (r *fakeImageStudioRepo) DeleteAsset(_ context.Context, userID, id int64) (*ImageStudioAsset, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	asset, ok := r.assets[id]
	if !ok || asset.UserID != userID {
		return nil, ErrImageStudioAssetNotFound
	}
	delete(r.assets, id)
	clone := *asset
	return &clone, nil
}

func (r *fakeImageStudioRepo) CreateTemplate(_ context.Context, tmpl *ImageStudioTemplate) (*ImageStudioTemplate, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.nextTemplateID++
	stored := *tmpl
	stored.ID = r.nextTemplateID
	now := time.Now().UTC()
	stored.CreatedAt = now
	stored.UpdatedAt = now
	r.templates[stored.ID] = &stored
	clone := stored
	return &clone, nil
}

func (r *fakeImageStudioRepo) GetTemplate(_ context.Context, userID, id int64) (*ImageStudioTemplate, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	tmpl, ok := r.templates[id]
	if !ok || tmpl.UserID != userID {
		return nil, ErrImageStudioTemplateNotFound
	}
	clone := *tmpl
	return &clone, nil
}

func (r *fakeImageStudioRepo) ListTemplates(_ context.Context, userID int64, filter ImageStudioTemplateFilter) ([]*ImageStudioTemplate, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	var out []*ImageStudioTemplate
	for _, tmpl := range r.templates {
		if tmpl.UserID != userID {
			continue
		}
		if filter.Favorite != nil && tmpl.Favorite != *filter.Favorite {
			continue
		}
		if filter.Tag != "" {
			matched := false
			for _, tag := range tmpl.Tags {
				if strings.EqualFold(tag, filter.Tag) {
					matched = true
					break
				}
			}
			if !matched {
				continue
			}
		}
		clone := *tmpl
		out = append(out, &clone)
	}
	return out, nil
}

func (r *fakeImageStudioRepo) UpdateTemplate(_ context.Context, tmpl *ImageStudioTemplate) (*ImageStudioTemplate, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	stored, ok := r.templates[tmpl.ID]
	if !ok || stored.UserID != tmpl.UserID {
		return nil, ErrImageStudioTemplateNotFound
	}
	clone := *tmpl
	clone.CreatedAt = stored.CreatedAt
	clone.UpdatedAt = time.Now().UTC()
	clone.UseCount = stored.UseCount
	clone.LastUsedAt = stored.LastUsedAt
	r.templates[tmpl.ID] = &clone
	result := clone
	return &result, nil
}

func (r *fakeImageStudioRepo) DeleteTemplate(_ context.Context, userID, id int64) (bool, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	tmpl, ok := r.templates[id]
	if !ok || tmpl.UserID != userID {
		return false, nil
	}
	delete(r.templates, id)
	return true, nil
}

func (r *fakeImageStudioRepo) MarkTemplateUsed(_ context.Context, userID, id int64) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	tmpl, ok := r.templates[id]
	if !ok || tmpl.UserID != userID {
		return ErrImageStudioTemplateNotFound
	}
	tmpl.UseCount++
	now := time.Now().UTC()
	tmpl.LastUsedAt = &now
	return nil
}
