package service

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode/utf8"

	"github.com/Wei-Shaw/sub2api/internal/config"
	infraerrors "github.com/Wei-Shaw/sub2api/internal/pkg/errors"
	"github.com/google/uuid"
)

const (
	ImageStudioStatusQueued    = "queued"
	ImageStudioStatusRunning   = "running"
	ImageStudioStatusSucceeded = "succeeded"
	ImageStudioStatusFailed    = "failed"
	ImageStudioStatusCanceled  = "canceled"

	ImageStudioModeGenerate = "generate"
	ImageStudioModeEdit     = "edit"

	ImageStudioUpscaleNone = ""
	ImageStudioUpscale2K   = "2k"
	ImageStudioUpscale4K   = "4k"

	imageStudioMaxPromptRunes  = 8000
	imageStudioMaxStyleRunes   = 2000
	imageStudioMaxNameRunes    = 100
	imageStudioMaxTemplateTags = 20
	imageStudioMaxTagRunes     = 32
	imageStudioMaxOutputCount  = 10

	defaultImageStudioWorkers          = 2
	defaultImageStudioMaxActivePerUser = 10
	defaultImageStudioJobTimeout       = 30 * time.Minute
	defaultImageStudioLeaseTTL         = 2 * time.Minute
	defaultImageStudioMaxRefImages     = 4
	defaultImageStudioMaxRefBytes      = int64(20 * 1024 * 1024)
	defaultImageStudioMaxTotalRefBytes = int64(32 * 1024 * 1024)
	defaultImageStudioMaxAssetBytes    = int64(64 * 1024 * 1024)
)

var (
	ErrImageStudioJobNotFound      = infraerrors.New(http.StatusNotFound, "IMAGE_STUDIO_JOB_NOT_FOUND", "image studio job not found")
	ErrImageStudioAssetNotFound    = infraerrors.New(http.StatusNotFound, "IMAGE_STUDIO_ASSET_NOT_FOUND", "image studio asset not found")
	ErrImageStudioTemplateNotFound = infraerrors.New(http.StatusNotFound, "IMAGE_STUDIO_TEMPLATE_NOT_FOUND", "image studio template not found")
	ErrImageStudioJobActive        = infraerrors.New(http.StatusConflict, "IMAGE_STUDIO_JOB_ACTIVE", "job is still queued or running")
	ErrImageStudioQueueFull        = infraerrors.New(http.StatusTooManyRequests, "IMAGE_STUDIO_QUEUE_FULL", "too many active image studio jobs")
)

func imageStudioBadRequest(message string) error {
	return infraerrors.New(http.StatusBadRequest, "IMAGE_STUDIO_INVALID_INPUT", message)
}

// imageStudioSizeTable 与前端的 GPT_IMAGE_SIZE_TABLE 保持一致。
// 每个尺寸都满足后端 image_billing_size.go 的档位归类（1K/2K/4K），
// 避免界面展示的清晰度与实际计费档不一致。
var imageStudioSizeTable = map[string]map[string]string{
	"1:1": {
		"1K": "1024x1024",
		"2K": "2048x2048",
		"4K": "2880x2880",
	},
	"16:9": {
		"2K": "2048x1152",
		"4K": "3840x2160",
	},
	"9:16": {
		"2K": "1152x2048",
		"4K": "2160x3840",
	},
}

var imageStudioSizeAspect = map[string]string{
	"1024x1024": "1:1",
	"2048x2048": "1:1",
	"2880x2880": "1:1",
	"2048x1152": "16:9",
	"3840x2160": "16:9",
	"1152x2048": "9:16",
	"2160x3840": "9:16",
}

var (
	imageStudioSizePattern  = regexp.MustCompile(`^([1-9][0-9]{1,4})x([1-9][0-9]{1,4})$`)
	imageStudioModel25Regex = regexp.MustCompile(`^(gpt-image-2\.[56]-(?:flare|sunburst)|gpt-image-2\.6)(-\d{4}-\d{2}-\d{2})?$`)
)

// ImageStudioJobParams 是任务与模板共用的生成参数快照。
type ImageStudioJobParams struct {
	Model                 string `json:"model,omitempty"`
	Count                 int    `json:"count"`
	AspectRatio           string `json:"aspect_ratio,omitempty"`
	Tier                  string `json:"tier,omitempty"`
	Size                  string `json:"size,omitempty"`
	Quality               string `json:"quality,omitempty"`
	BackgroundTransparent bool   `json:"background_transparent,omitempty"`
	OutputFormat          string `json:"output_format,omitempty"`
	Style                 string `json:"style,omitempty"`
	Upscale               string `json:"upscale,omitempty"`
}

// ImageStudioInputFile 描述任务的一张参考图。FileName 是存储目录内的相对路径。
type ImageStudioInputFile struct {
	Index    int    `json:"index"`
	FileName string `json:"file_name"`
	MimeType string `json:"mime_type"`
	Bytes    int64  `json:"bytes"`
}

// ImageStudioJob 是工作台任务（队列、历史与详情）的对外表示。
type ImageStudioJob struct {
	ID           int64                  `json:"id"`
	UserID       int64                  `json:"-"`
	APIKeyID     int64                  `json:"api_key_id"`
	APIKeyName   string                 `json:"api_key_name,omitempty"`
	Status       string                 `json:"status"`
	Mode         string                 `json:"mode"`
	Model        string                 `json:"model"`
	Prompt       string                 `json:"prompt"`
	Params       ImageStudioJobParams   `json:"params"`
	InputFiles   []ImageStudioInputFile `json:"inputs,omitempty"`
	ErrorMessage string                 `json:"error_message,omitempty"`
	Warning      string                 `json:"warning,omitempty"`
	DurationMS   int64                  `json:"duration_ms"`
	StartedAt    *time.Time             `json:"started_at,omitempty"`
	FinishedAt   *time.Time             `json:"finished_at,omitempty"`
	CreatedAt    time.Time              `json:"created_at"`
	UpdatedAt    time.Time              `json:"updated_at"`
	Assets       []ImageStudioAsset     `json:"assets"`

	// 仅执行器内部使用，不对外暴露。
	ClientIP       string `json:"-"`
	QueueOwner     string `json:"-"`
	QueueLeaseTill int64  `json:"-"`
	Attempts       int    `json:"-"`
}

// ImageStudioAsset 是一张已生成并保存在服务端的图片。
type ImageStudioAsset struct {
	ID            int64                 `json:"id"`
	JobID         int64                 `json:"job_id"`
	UserID        int64                 `json:"-"`
	Index         int                   `json:"index"`
	FileName      string                `json:"file_name,omitempty"`
	MimeType      string                `json:"mime_type"`
	Width         int                   `json:"width"`
	Height        int                   `json:"height"`
	Bytes         int64                 `json:"bytes"`
	RequestedSize string                `json:"requested_size,omitempty"`
	ActualSize    string                `json:"actual_size,omitempty"`
	Model         string                `json:"model,omitempty"`
	Quality       string                `json:"quality,omitempty"`
	OutputFormat  string                `json:"output_format,omitempty"`
	RevisedPrompt string                `json:"revised_prompt,omitempty"`
	Upscaled      bool                  `json:"upscaled"`
	CreatedAt     time.Time             `json:"created_at"`
	JobPrompt     string                `json:"job_prompt,omitempty"`
	JobModel      string                `json:"job_model,omitempty"`
	JobMode       string                `json:"job_mode,omitempty"`
	JobStatus     string                `json:"job_status,omitempty"`
	JobParams     *ImageStudioJobParams `json:"job_params,omitempty"`
}

// ImageStudioTemplate 是用户的提示词模板。
type ImageStudioTemplate struct {
	ID         int64                `json:"id"`
	UserID     int64                `json:"-"`
	Name       string               `json:"name"`
	Prompt     string               `json:"prompt"`
	Tags       []string             `json:"tags"`
	Params     ImageStudioJobParams `json:"params"`
	Favorite   bool                 `json:"favorite"`
	UseCount   int                  `json:"use_count"`
	LastUsedAt *time.Time           `json:"last_used_at,omitempty"`
	CreatedAt  time.Time            `json:"created_at"`
	UpdatedAt  time.Time            `json:"updated_at"`
}

type ImageStudioCreateJobRequest struct {
	APIKeyID              int64    `json:"api_key_id"`
	Mode                  string   `json:"mode"`
	Model                 string   `json:"model"`
	Prompt                string   `json:"prompt"`
	Count                 int      `json:"count"`
	AspectRatio           string   `json:"aspect_ratio"`
	Tier                  string   `json:"tier"`
	Size                  string   `json:"size"`
	Quality               string   `json:"quality"`
	BackgroundTransparent bool     `json:"background_transparent"`
	OutputFormat          string   `json:"output_format"`
	Style                 string   `json:"style"`
	Upscale               string   `json:"upscale"`
	TemplateID            int64    `json:"template_id"`
	InputImages           []string `json:"input_images"`
	ClientIP              string   `json:"-"`
}

type ImageStudioJobFilter struct {
	Page     int
	PageSize int
	Status   string
	Keyword  string
}

type ImageStudioAssetFilter struct {
	Page        int
	PageSize    int
	Keyword     string
	Model       string
	Orientation string // all / landscape / portrait / square
}

type ImageStudioTemplateFilter struct {
	Keyword  string
	Tag      string
	Sort     string // updated / used / name
	Favorite *bool
}

type ImageStudioTemplatePatch struct {
	Name     *string
	Prompt   *string
	Tags     *[]string
	Params   *ImageStudioJobParams
	Favorite *bool
}

type ImageStudioJobCompletion struct {
	Status       string
	ErrorMessage string
	Warning      string
	DurationMS   int64
}

// ImageStudioRepository 是工作台持久化层接口；实现位于 repository 包。
type ImageStudioRepository interface {
	CreateJob(ctx context.Context, job *ImageStudioJob) (*ImageStudioJob, error)
	GetJob(ctx context.Context, userID, id int64) (*ImageStudioJob, error)
	ListJobs(ctx context.Context, userID int64, filter ImageStudioJobFilter) ([]*ImageStudioJob, int64, error)
	CountActiveJobs(ctx context.Context, userID int64) (int64, error)
	ClaimNextQueuedJob(ctx context.Context, owner string, leaseUntil time.Time) (*ImageStudioJob, error)
	RenewJobLease(ctx context.Context, jobID int64, owner string, leaseUntil time.Time) (bool, error)
	CompleteJob(ctx context.Context, jobID int64, owner string, completion ImageStudioJobCompletion) (bool, error)
	MarkStaleRunningFailed(ctx context.Context, now time.Time, message string) (int64, error)
	CancelJob(ctx context.Context, userID, id int64) (*ImageStudioJob, bool, error)
	DeleteJob(ctx context.Context, userID, id int64) (bool, error)

	InsertAssets(ctx context.Context, jobID, userID int64, assets []ImageStudioAsset) ([]ImageStudioAsset, error)
	GetAsset(ctx context.Context, userID, id int64) (*ImageStudioAsset, error)
	ListAssets(ctx context.Context, userID int64, filter ImageStudioAssetFilter) ([]*ImageStudioAsset, int64, error)
	DeleteAsset(ctx context.Context, userID, id int64) (*ImageStudioAsset, error)

	CreateTemplate(ctx context.Context, tmpl *ImageStudioTemplate) (*ImageStudioTemplate, error)
	GetTemplate(ctx context.Context, userID, id int64) (*ImageStudioTemplate, error)
	ListTemplates(ctx context.Context, userID int64, filter ImageStudioTemplateFilter) ([]*ImageStudioTemplate, error)
	UpdateTemplate(ctx context.Context, tmpl *ImageStudioTemplate) (*ImageStudioTemplate, error)
	DeleteTemplate(ctx context.Context, userID, id int64) (bool, error)
	MarkTemplateUsed(ctx context.Context, userID, id int64) error
}

// ImageStudioService 负责工作台的任务队列、资产存储与模板管理。
type imageStudioAPIKeyLoader interface {
	GetByID(ctx context.Context, id int64) (*APIKey, error)
}

type ImageStudioService struct {
	repo          ImageStudioRepository
	apiKeyService imageStudioAPIKeyLoader
	cfg           *config.Config
	storageDir    string
	owner         string

	handlerMu        sync.RWMutex
	executionHandler http.Handler

	wake       chan struct{}
	workerMu   sync.Mutex
	workerStop context.CancelFunc
	workerDone chan struct{}
	started    atomic.Bool

	jobCancelMu sync.Mutex
	jobCancels  map[int64]context.CancelFunc
}

func NewImageStudioService(repo ImageStudioRepository, apiKeyService imageStudioAPIKeyLoader, cfg *config.Config) *ImageStudioService {
	svc := &ImageStudioService{
		repo:          repo,
		apiKeyService: apiKeyService,
		cfg:           cfg,
		owner:         "studio-" + strings.ReplaceAll(uuid.NewString(), "-", "")[:24],
		wake:          make(chan struct{}, 1),
		jobCancels:    make(map[int64]context.CancelFunc),
	}
	svc.storageDir = resolveImageStudioStorageDir(cfg)
	return svc
}

func ProvideImageStudioService(repo ImageStudioRepository, apiKeyService *APIKeyService, cfg *config.Config) *ImageStudioService {
	return NewImageStudioService(repo, apiKeyService, cfg)
}

func resolveImageStudioStorageDir(cfg *config.Config) string {
	if cfg != nil && strings.TrimSpace(cfg.ImageStudio.StorageDir) != "" {
		return filepath.Clean(strings.TrimSpace(cfg.ImageStudio.StorageDir))
	}
	dataDir := strings.TrimSpace(os.Getenv("DATA_DIR"))
	if dataDir == "" && cfg != nil {
		dataDir = strings.TrimSpace(cfg.Pricing.DataDir)
	}
	if dataDir == "" {
		dataDir = "./data"
	}
	return filepath.Join(filepath.Clean(dataDir), "image-studio")
}

func (s *ImageStudioService) configuredWorkers() int {
	workers := defaultImageStudioWorkers
	if s.cfg != nil {
		workers = s.cfg.ImageStudio.Workers
	}
	if workers < 0 {
		return 0
	}
	if workers > 32 {
		return 32
	}
	return workers
}

func (s *ImageStudioService) maxActiveJobsPerUser() int {
	limit := defaultImageStudioMaxActivePerUser
	if s.cfg != nil && s.cfg.ImageStudio.MaxQueuedPerUser > 0 {
		limit = s.cfg.ImageStudio.MaxQueuedPerUser
	}
	return limit
}

func (s *ImageStudioService) jobTimeout() time.Duration {
	timeout := defaultImageStudioJobTimeout
	if s.cfg != nil && s.cfg.ImageStudio.JobTimeoutSeconds > 0 {
		timeout = time.Duration(s.cfg.ImageStudio.JobTimeoutSeconds) * time.Second
	}
	return timeout
}

func (s *ImageStudioService) leaseTTL() time.Duration {
	ttl := defaultImageStudioLeaseTTL
	if s.cfg != nil && s.cfg.ImageStudio.LeaseSeconds > 0 {
		ttl = time.Duration(s.cfg.ImageStudio.LeaseSeconds) * time.Second
	}
	return ttl
}

func (s *ImageStudioService) maxReferenceImages() int {
	limit := defaultImageStudioMaxRefImages
	if s.cfg != nil && s.cfg.ImageStudio.MaxReferenceImages > 0 {
		limit = s.cfg.ImageStudio.MaxReferenceImages
	}
	if limit > 4 {
		limit = 4
	}
	return limit
}

func (s *ImageStudioService) maxReferenceBytes() int64 {
	if s.cfg != nil && s.cfg.ImageStudio.MaxReferenceBytes > 0 {
		return s.cfg.ImageStudio.MaxReferenceBytes
	}
	return defaultImageStudioMaxRefBytes
}

func (s *ImageStudioService) maxTotalReferenceBytes() int64 {
	if s.cfg != nil && s.cfg.ImageStudio.MaxTotalReferenceBytes > 0 {
		return s.cfg.ImageStudio.MaxTotalReferenceBytes
	}
	return defaultImageStudioMaxTotalRefBytes
}

func (s *ImageStudioService) maxAssetBytes() int64 {
	if s.cfg != nil && s.cfg.ImageStudio.MaxAssetBytes > 0 {
		return s.cfg.ImageStudio.MaxAssetBytes
	}
	return defaultImageStudioMaxAssetBytes
}

// IsGptImageStudioModel 与前端 isGptImageModel 保持一致。
func IsGptImageStudioModel(model string) bool {
	return regexp.MustCompile(`^gpt-image(-|$)`).MatchString(strings.ToLower(strings.TrimSpace(model)))
}

func IsImageStudioImage25Model(model string) bool {
	normalized := strings.ToLower(strings.TrimSpace(model))
	normalized = strings.TrimSuffix(strings.TrimSuffix(normalized, "-2k"), "-4k")
	return imageStudioModel25Regex.MatchString(normalized)
}

func NormalizeImageStudioSize(aspect, tier string) (string, bool) {
	aspect = strings.TrimSpace(aspect)
	tier = strings.ToUpper(strings.TrimSpace(tier))
	if aspect == "" || tier == "" || tier == "AUTO" {
		return "", false
	}
	byTier, ok := imageStudioSizeTable[aspect]
	if !ok {
		return "", false
	}
	size, ok := byTier[tier]
	return size, ok
}

func isAllowedImageStudioSize(size string) bool {
	if size == "" || size == "auto" {
		return true
	}
	if !imageStudioSizePattern.MatchString(size) {
		return false
	}
	_, ok := imageStudioSizeAspect[size]
	return ok
}

func normalizeImageStudioAspect(value string) (string, error) {
	value = strings.TrimSpace(value)
	switch value {
	case "", "auto":
		return "", nil
	case "1:1", "16:9", "9:16":
		return value, nil
	default:
		return "", imageStudioBadRequest("不支持的画面比例")
	}
}

func normalizeImageStudioTier(value string) (string, error) {
	value = strings.ToUpper(strings.TrimSpace(value))
	switch value {
	case "", "AUTO":
		return "", nil
	case "1K", "2K", "4K":
		return value, nil
	default:
		return "", imageStudioBadRequest("不支持的清晰度档位")
	}
}

func normalizeImageStudioQuality(value, model string) (string, error) {
	if !IsGptImageStudioModel(model) {
		return "", nil
	}
	value = strings.ToLower(strings.TrimSpace(value))
	switch value {
	case "", "auto":
		return "", nil
	case "low", "medium", "high":
		return value, nil
	case "xhigh", "max":
		if !IsImageStudioImage25Model(model) {
			return "high", nil
		}
		return value, nil
	default:
		return "", imageStudioBadRequest("不支持的图片质量")
	}
}

func normalizeImageStudioOutputFormat(value string) (string, error) {
	value = strings.ToLower(strings.TrimPrefix(strings.TrimSpace(value), "."))
	switch value {
	case "", "png", "jpeg", "jpg", "webp":
		if value == "jpg" {
			return "jpeg", nil
		}
		return value, nil
	default:
		return "", imageStudioBadRequest("不支持的输出格式")
	}
}

func normalizeImageStudioUpscale(value string) string {
	switch strings.ToLower(strings.TrimSpace(value)) {
	case "2k":
		return ImageStudioUpscale2K
	case "4k":
		return ImageStudioUpscale4K
	default:
		return ImageStudioUpscaleNone
	}
}

func normalizeImageStudioParams(params ImageStudioJobParams, model string) (ImageStudioJobParams, error) {
	normalized := ImageStudioJobParams{Model: model}
	count := params.Count
	if count == 0 {
		count = 1
	}
	if count < 1 || count > imageStudioMaxOutputCount {
		return normalized, imageStudioBadRequest(fmt.Sprintf("生成数量必须在 1 到 %d 之间", imageStudioMaxOutputCount))
	}
	normalized.Count = count
	aspect, err := normalizeImageStudioAspect(params.AspectRatio)
	if err != nil {
		return normalized, err
	}
	tier, err := normalizeImageStudioTier(params.Tier)
	if err != nil {
		return normalized, err
	}
	size := strings.ToLower(strings.TrimSpace(params.Size))
	if size == "auto" {
		size = ""
	}
	if size == "" && aspect != "" && tier != "" {
		size, _ = NormalizeImageStudioSize(aspect, tier)
	}
	if IsGptImageStudioModel(model) {
		if !isAllowedImageStudioSize(size) {
			return normalized, imageStudioBadRequest("不支持的图片尺寸")
		}
		if size != "" {
			if aspect == "" {
				aspect = imageStudioSizeAspect[size]
			}
			if tier == "" && aspect != "" {
				for candidateTier, candidateSize := range imageStudioSizeTable[aspect] {
					if candidateSize == size {
						tier = candidateTier
						break
					}
				}
			}
		}
	} else {
		// 非 gpt-image 模型由上游自行决定尺寸；不发送高级规格参数。
		size = ""
		tier = ""
	}
	quality, err := normalizeImageStudioQuality(params.Quality, model)
	if err != nil {
		return normalized, err
	}
	outputFormat, err := normalizeImageStudioOutputFormat(params.OutputFormat)
	if err != nil {
		return normalized, err
	}
	if !IsGptImageStudioModel(model) {
		outputFormat = ""
	}
	style := strings.TrimSpace(params.Style)
	if utf8.RuneCountInString(style) > imageStudioMaxStyleRunes {
		return normalized, imageStudioBadRequest(fmt.Sprintf("风格描述不能超过 %d 个字符", imageStudioMaxStyleRunes))
	}
	normalized.AspectRatio = aspect
	normalized.Tier = tier
	normalized.Size = size
	normalized.Quality = quality
	normalized.BackgroundTransparent = params.BackgroundTransparent && IsGptImageStudioModel(model)
	normalized.OutputFormat = outputFormat
	normalized.Style = style
	normalized.Upscale = normalizeImageStudioUpscale(params.Upscale)
	return normalized, nil
}

// normalizeImageStudioTemplateParams 允许模板保存空模型（表示套用时沿用当前模型）。
func normalizeImageStudioTemplateParams(params ImageStudioJobParams) (ImageStudioJobParams, string, error) {
	model := strings.TrimSpace(params.Model)
	if len(model) > 128 {
		return params, "", imageStudioBadRequest("模型名称过长")
	}
	aspect, err := normalizeImageStudioAspect(params.AspectRatio)
	if err != nil {
		return params, "", err
	}
	tier, err := normalizeImageStudioTier(params.Tier)
	if err != nil {
		return params, "", err
	}
	size := strings.ToLower(strings.TrimSpace(params.Size))
	if size == "auto" {
		size = ""
	}
	if size == "" && aspect != "" && tier != "" {
		size, _ = NormalizeImageStudioSize(aspect, tier)
	}
	if model != "" && !IsGptImageStudioModel(model) {
		size = ""
		tier = ""
	}
	if size != "" && model != "" && IsGptImageStudioModel(model) && !isAllowedImageStudioSize(size) {
		return params, "", imageStudioBadRequest("不支持的图片尺寸")
	}
	if size != "" && model == "" && !isAllowedImageStudioSize(size) {
		return params, "", imageStudioBadRequest("不支持的图片尺寸")
	}
	quality, err := normalizeImageStudioQuality(params.Quality, model)
	if err != nil {
		return params, "", err
	}
	if model == "" {
		// 未指定模型时保留合法质量枚举，套用后再按实际模型归一化。
		quality = strings.ToLower(strings.TrimSpace(params.Quality))
		switch quality {
		case "", "auto", "low", "medium", "high", "xhigh", "max":
		default:
			return params, "", imageStudioBadRequest("不支持的图片质量")
		}
		if quality == "auto" {
			quality = ""
		}
	}
	outputFormat, err := normalizeImageStudioOutputFormat(params.OutputFormat)
	if err != nil {
		return params, "", err
	}
	if model != "" && !IsGptImageStudioModel(model) {
		quality = ""
		outputFormat = ""
	}
	count := params.Count
	if count == 0 {
		count = 1
	}
	if count < 1 || count > imageStudioMaxOutputCount {
		return params, "", imageStudioBadRequest(fmt.Sprintf("生成数量必须在 1 到 %d 之间", imageStudioMaxOutputCount))
	}
	style := strings.TrimSpace(params.Style)
	if utf8.RuneCountInString(style) > imageStudioMaxStyleRunes {
		return params, "", imageStudioBadRequest(fmt.Sprintf("风格描述不能超过 %d 个字符", imageStudioMaxStyleRunes))
	}
	normalized := ImageStudioJobParams{
		Model:                 model,
		Count:                 count,
		AspectRatio:           aspect,
		Tier:                  tier,
		Size:                  size,
		Quality:               quality,
		BackgroundTransparent: params.BackgroundTransparent && (model == "" || IsGptImageStudioModel(model)),
		OutputFormat:          outputFormat,
		Style:                 style,
		Upscale:               normalizeImageStudioUpscale(params.Upscale),
	}
	return normalized, model, nil
}

// NormalizeImageStudioJobRequest 校验并归一化创建任务请求，返回 model、mode 与参数快照。
func NormalizeImageStudioJobRequest(req ImageStudioCreateJobRequest) (model, prompt, mode string, params ImageStudioJobParams, err error) {
	prompt = strings.TrimSpace(req.Prompt)
	if prompt == "" {
		return "", "", "", params, imageStudioBadRequest("请输入提示词")
	}
	if utf8.RuneCountInString(prompt) > imageStudioMaxPromptRunes {
		return "", "", "", params, imageStudioBadRequest(fmt.Sprintf("提示词不能超过 %d 个字符", imageStudioMaxPromptRunes))
	}
	model = strings.TrimSpace(req.Model)
	if model == "" {
		return "", "", "", params, imageStudioBadRequest("请选择模型")
	}
	if len(model) > 128 {
		return "", "", "", params, imageStudioBadRequest("模型名称过长")
	}
	mode = strings.ToLower(strings.TrimSpace(req.Mode))
	if mode == "" {
		if len(req.InputImages) > 0 {
			mode = ImageStudioModeEdit
		} else {
			mode = ImageStudioModeGenerate
		}
	}
	if mode != ImageStudioModeGenerate && mode != ImageStudioModeEdit {
		return "", "", "", params, imageStudioBadRequest("不支持的生成模式")
	}
	if mode == ImageStudioModeEdit && len(req.InputImages) == 0 {
		return "", "", "", params, imageStudioBadRequest("图生图需要上传参考图片")
	}
	if mode == ImageStudioModeGenerate && len(req.InputImages) > 0 {
		mode = ImageStudioModeEdit
	}
	params = ImageStudioJobParams{
		Count:                 req.Count,
		AspectRatio:           req.AspectRatio,
		Tier:                  req.Tier,
		Size:                  req.Size,
		Quality:               req.Quality,
		BackgroundTransparent: req.BackgroundTransparent,
		OutputFormat:          req.OutputFormat,
		Style:                 req.Style,
		Upscale:               req.Upscale,
	}
	params, err = normalizeImageStudioParams(params, model)
	if err != nil {
		return "", "", "", params, err
	}
	return model, prompt, mode, params, nil
}

func ImageStudioEffectivePrompt(prompt, style string) string {
	prompt = strings.TrimSpace(prompt)
	style = strings.TrimSpace(style)
	if style == "" {
		return prompt
	}
	if prompt == "" {
		return style
	}
	return prompt + "\n\n" + style
}

// BuildImageStudioGatewayPayload 生成发往网关的请求体字段（JSON 生成与 multipart 编辑共用）。
// 非 gpt-image 模型只发送 model/prompt/n，避免多余字段被上游中转拒绝。
func BuildImageStudioGatewayPayload(job *ImageStudioJob) map[string]any {
	if job == nil {
		return map[string]any{}
	}
	count := job.Params.Count
	if count < 1 {
		count = 1
	}
	payload := map[string]any{
		"model":  strings.TrimSpace(job.Model),
		"prompt": ImageStudioEffectivePrompt(job.Prompt, job.Params.Style),
		"n":      count,
	}
	if !IsGptImageStudioModel(job.Model) {
		return payload
	}
	payload["response_format"] = "b64_json"
	if job.Params.Size != "" && job.Params.Size != "auto" {
		payload["size"] = job.Params.Size
	}
	if job.Params.Quality != "" && !strings.EqualFold(job.Params.Quality, "auto") {
		payload["quality"] = job.Params.Quality
	}
	if job.Params.BackgroundTransparent {
		payload["background"] = "transparent"
	}
	if job.Params.OutputFormat != "" {
		payload["output_format"] = job.Params.OutputFormat
	}
	return payload
}

// storagePath 将数据库中的相对路径安全地解析到存储根目录内。
func (s *ImageStudioService) storagePath(rel string) (string, error) {
	rel = strings.TrimSpace(rel)
	if rel == "" {
		return "", errImageStudioInvalidPath
	}
	clean := filepath.Clean(filepath.FromSlash(rel))
	if clean == "." || filepath.IsAbs(clean) || clean == ".." || strings.HasPrefix(clean, ".."+string(filepath.Separator)) {
		return "", errImageStudioInvalidPath
	}
	return filepath.Join(s.storageDir, clean), nil
}

var errImageStudioInvalidPath = errors.New("invalid image studio storage path")

func (s *ImageStudioService) writeStorageFile(rel string, data []byte) error {
	path, err := s.storagePath(rel)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	return os.WriteFile(path, data, 0o600)
}

func (s *ImageStudioService) readStorageFile(rel string) ([]byte, error) {
	path, err := s.storagePath(rel)
	if err != nil {
		return nil, err
	}
	data, err := os.ReadFile(path)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, infraerrors.New(http.StatusNotFound, "IMAGE_STUDIO_FILE_NOT_FOUND", "image studio file not found")
		}
		return nil, err
	}
	return data, nil
}

func (s *ImageStudioService) storageFilePath(rel string) (string, error) {
	path, err := s.storagePath(rel)
	if err != nil {
		return "", err
	}
	if _, err := os.Stat(path); err != nil {
		if os.IsNotExist(err) {
			return "", infraerrors.New(http.StatusNotFound, "IMAGE_STUDIO_FILE_NOT_FOUND", "image studio file not found")
		}
		return "", err
	}
	return path, nil
}

func (s *ImageStudioService) removeStorageFile(rel string) {
	if path, err := s.storagePath(rel); err == nil {
		_ = os.Remove(path)
	}
}

func (s *ImageStudioService) removeStorageDir(rel string) {
	if path, err := s.storagePath(rel); err == nil {
		_ = os.RemoveAll(path)
	}
}

func (s *ImageStudioService) notifyWorker() {
	if s == nil || s.wake == nil {
		return
	}
	select {
	case s.wake <- struct{}{}:
	default:
	}
}

// CreateJob 校验 Key 与输入，保存参考图并写入排队任务。
func (s *ImageStudioService) CreateJob(ctx context.Context, userID int64, req ImageStudioCreateJobRequest) (*ImageStudioJob, error) {
	if s == nil || s.repo == nil {
		return nil, infraerrors.New(http.StatusServiceUnavailable, "IMAGE_STUDIO_UNAVAILABLE", "image studio is unavailable")
	}
	model, prompt, mode, params, err := NormalizeImageStudioJobRequest(req)
	if err != nil {
		return nil, err
	}
	if req.APIKeyID <= 0 {
		return nil, imageStudioBadRequest("请选择 API Key")
	}
	if s.apiKeyService == nil {
		return nil, infraerrors.New(http.StatusServiceUnavailable, "IMAGE_STUDIO_UNAVAILABLE", "image studio is unavailable")
	}
	apiKey, err := s.apiKeyService.GetByID(ctx, req.APIKeyID)
	if err != nil || apiKey == nil {
		return nil, imageStudioBadRequest("API Key 不存在")
	}
	if apiKey.UserID != userID {
		return nil, errImageStudioAPIKeyNotOwned
	}
	if !apiKey.IsActive() {
		return nil, imageStudioBadRequest("API Key 已停用")
	}
	if reason, ok := checkImageStudioAPIKeyEligibility(apiKey); !ok {
		return nil, imageStudioBadRequest(reason)
	}
	active, err := s.repo.CountActiveJobs(ctx, userID)
	if err != nil {
		return nil, err
	}
	if active >= int64(s.maxActiveJobsPerUser()) {
		return nil, ErrImageStudioQueueFull
	}

	prepared, err := s.prepareImageStudioInputs(req.InputImages)
	if err != nil {
		return nil, err
	}
	var inputDir string
	var inputFiles []ImageStudioInputFile
	if len(prepared) > 0 {
		inputDir = "inputs/" + strings.ReplaceAll(uuid.NewString(), "-", "")
		for index, item := range prepared {
			rel := fmt.Sprintf("%s/%d.%s", inputDir, index, extensionForImageMime(item.mimeType))
			if writeErr := s.writeStorageFile(rel, item.data); writeErr != nil {
				s.removeStorageDir(inputDir)
				return nil, fmt.Errorf("保存参考图片失败: %w", writeErr)
			}
			inputFiles = append(inputFiles, ImageStudioInputFile{
				Index:    index,
				FileName: rel,
				MimeType: item.mimeType,
				Bytes:    int64(len(item.data)),
			})
		}
	}

	job := &ImageStudioJob{
		UserID:     userID,
		APIKeyID:   apiKey.ID,
		APIKeyName: apiKey.Name,
		Status:     ImageStudioStatusQueued,
		Mode:       mode,
		Model:      model,
		Prompt:     prompt,
		Params:     params,
		InputFiles: inputFiles,
		ClientIP:   strings.TrimSpace(req.ClientIP),
	}
	created, err := s.repo.CreateJob(ctx, job)
	if err != nil {
		if inputDir != "" {
			s.removeStorageDir(inputDir)
		}
		return nil, err
	}
	if req.TemplateID > 0 {
		if markErr := s.repo.MarkTemplateUsed(ctx, userID, req.TemplateID); markErr != nil {
			// 模板使用次数只是统计信息，不影响任务提交。
			_ = markErr
		}
	}
	s.notifyWorker()
	return created, nil
}

var errImageStudioAPIKeyNotOwned = infraerrors.New(http.StatusForbidden, "IMAGE_STUDIO_API_KEY_FORBIDDEN", "API Key does not belong to current user")

func checkImageStudioAPIKeyEligibility(apiKey *APIKey) (string, bool) {
	if apiKey == nil || apiKey.Group == nil {
		return "该 API Key 未绑定分组", false
	}
	switch apiKey.Group.Platform {
	case PlatformOpenAI, PlatformGrok, PlatformComposite:
	default:
		return "该分组平台不支持生图接口", false
	}
	if !GroupAllowsImageGeneration(apiKey.Group) {
		return ImageGenerationPermissionMessage(), false
	}
	return "", true
}

func (s *ImageStudioService) GetJob(ctx context.Context, userID, id int64) (*ImageStudioJob, error) {
	if s == nil || s.repo == nil {
		return nil, infraerrors.New(http.StatusServiceUnavailable, "IMAGE_STUDIO_UNAVAILABLE", "image studio is unavailable")
	}
	return s.repo.GetJob(ctx, userID, id)
}

func (s *ImageStudioService) ListJobs(ctx context.Context, userID int64, filter ImageStudioJobFilter) ([]*ImageStudioJob, int64, error) {
	if s == nil || s.repo == nil {
		return nil, 0, infraerrors.New(http.StatusServiceUnavailable, "IMAGE_STUDIO_UNAVAILABLE", "image studio is unavailable")
	}
	if filter.Page <= 0 {
		filter.Page = 1
	}
	if filter.PageSize <= 0 || filter.PageSize > 100 {
		filter.PageSize = 20
	}
	filter.Status = strings.ToLower(strings.TrimSpace(filter.Status))
	switch filter.Status {
	case "", "all", ImageStudioStatusQueued, ImageStudioStatusRunning, ImageStudioStatusSucceeded, ImageStudioStatusFailed, ImageStudioStatusCanceled:
	default:
		filter.Status = ""
	}
	if filter.Status == "all" {
		filter.Status = ""
	}
	filter.Keyword = strings.TrimSpace(filter.Keyword)
	if len([]rune(filter.Keyword)) > 200 {
		filter.Keyword = string([]rune(filter.Keyword)[:200])
	}
	return s.repo.ListJobs(ctx, userID, filter)
}

func (s *ImageStudioService) CancelJob(ctx context.Context, userID, id int64) (*ImageStudioJob, error) {
	if s == nil || s.repo == nil {
		return nil, infraerrors.New(http.StatusServiceUnavailable, "IMAGE_STUDIO_UNAVAILABLE", "image studio is unavailable")
	}
	job, err := s.repo.GetJob(ctx, userID, id)
	if err != nil {
		return nil, err
	}
	if job.Status != ImageStudioStatusQueued && job.Status != ImageStudioStatusRunning {
		return job, nil
	}
	s.jobCancelMu.Lock()
	cancel := s.jobCancels[id]
	s.jobCancelMu.Unlock()
	updated, ok, err := s.repo.CancelJob(ctx, userID, id)
	if err != nil {
		return nil, err
	}
	if cancel != nil {
		cancel()
	}
	if ok && updated != nil {
		return updated, nil
	}
	return s.repo.GetJob(ctx, userID, id)
}

func (s *ImageStudioService) DeleteJob(ctx context.Context, userID, id int64) error {
	if s == nil || s.repo == nil {
		return infraerrors.New(http.StatusServiceUnavailable, "IMAGE_STUDIO_UNAVAILABLE", "image studio is unavailable")
	}
	job, err := s.repo.GetJob(ctx, userID, id)
	if err != nil {
		return err
	}
	if job.Status == ImageStudioStatusQueued || job.Status == ImageStudioStatusRunning {
		return ErrImageStudioJobActive
	}
	deleted, err := s.repo.DeleteJob(ctx, userID, id)
	if err != nil {
		return err
	}
	if !deleted {
		return ErrImageStudioJobNotFound
	}
	for _, asset := range job.Assets {
		s.removeStorageFile(asset.FileName)
	}
	s.removeStorageJobInputs(job.InputFiles)
	return nil
}

func (s *ImageStudioService) removeStorageJobInputs(inputs []ImageStudioInputFile) {
	dirs := make(map[string]struct{})
	for _, input := range inputs {
		s.removeStorageFile(input.FileName)
		if slash := strings.LastIndex(input.FileName, "/"); slash > 0 {
			dirs[input.FileName[:slash]] = struct{}{}
		}
	}
	for dir := range dirs {
		s.removeStorageDir(dir)
	}
}

func (s *ImageStudioService) ListAssets(ctx context.Context, userID int64, filter ImageStudioAssetFilter) ([]*ImageStudioAsset, int64, error) {
	if s == nil || s.repo == nil {
		return nil, 0, infraerrors.New(http.StatusServiceUnavailable, "IMAGE_STUDIO_UNAVAILABLE", "image studio is unavailable")
	}
	if filter.Page <= 0 {
		filter.Page = 1
	}
	if filter.PageSize <= 0 || filter.PageSize > 100 {
		filter.PageSize = 16
	}
	filter.Keyword = strings.TrimSpace(filter.Keyword)
	filter.Model = strings.TrimSpace(filter.Model)
	switch strings.ToLower(strings.TrimSpace(filter.Orientation)) {
	case "landscape", "portrait", "square":
		filter.Orientation = strings.ToLower(strings.TrimSpace(filter.Orientation))
	default:
		filter.Orientation = ""
	}
	return s.repo.ListAssets(ctx, userID, filter)
}

// GetAssetForDownload 校验归属并返回资产记录与磁盘绝对路径。
func (s *ImageStudioService) GetAssetForDownload(ctx context.Context, userID, id int64) (*ImageStudioAsset, string, error) {
	if s == nil || s.repo == nil {
		return nil, "", infraerrors.New(http.StatusServiceUnavailable, "IMAGE_STUDIO_UNAVAILABLE", "image studio is unavailable")
	}
	asset, err := s.repo.GetAsset(ctx, userID, id)
	if err != nil {
		return nil, "", err
	}
	path, err := s.storageFilePath(asset.FileName)
	if err != nil {
		return nil, "", err
	}
	return asset, path, nil
}

func (s *ImageStudioService) DeleteAsset(ctx context.Context, userID, id int64) error {
	if s == nil || s.repo == nil {
		return infraerrors.New(http.StatusServiceUnavailable, "IMAGE_STUDIO_UNAVAILABLE", "image studio is unavailable")
	}
	asset, err := s.repo.DeleteAsset(ctx, userID, id)
	if err != nil {
		return err
	}
	if asset != nil {
		s.removeStorageFile(asset.FileName)
	}
	return nil
}

// GetJobInputFilePath 返回任务参考图的磁盘路径（仅任务所有者可访问）。
func (s *ImageStudioService) GetJobInputFilePath(ctx context.Context, userID, jobID int64, index int) (string, string, error) {
	job, err := s.GetJob(ctx, userID, jobID)
	if err != nil {
		return "", "", err
	}
	for _, input := range job.InputFiles {
		if input.Index == index {
			path, err := s.storageFilePath(input.FileName)
			if err != nil {
				return "", "", err
			}
			return path, input.MimeType, nil
		}
	}
	return "", "", ErrImageStudioAssetNotFound
}

func normalizeImageStudioTags(tags []string) ([]string, error) {
	out := make([]string, 0, len(tags))
	seen := make(map[string]struct{}, len(tags))
	for _, tag := range tags {
		tag = strings.TrimSpace(tag)
		if tag == "" {
			continue
		}
		if utf8.RuneCountInString(tag) > imageStudioMaxTagRunes {
			return nil, imageStudioBadRequest(fmt.Sprintf("单个标签不能超过 %d 个字符", imageStudioMaxTagRunes))
		}
		key := strings.ToLower(tag)
		if _, ok := seen[key]; ok {
			continue
		}
		seen[key] = struct{}{}
		out = append(out, tag)
	}
	if len(out) > imageStudioMaxTemplateTags {
		return nil, imageStudioBadRequest(fmt.Sprintf("标签数量不能超过 %d 个", imageStudioMaxTemplateTags))
	}
	return out, nil
}

func normalizeImageStudioTemplate(tmpl *ImageStudioTemplate) error {
	if tmpl == nil {
		return imageStudioBadRequest("模板无效")
	}
	tmpl.Name = strings.TrimSpace(tmpl.Name)
	if tmpl.Name == "" {
		tmpl.Name = "未命名模板"
	}
	if utf8.RuneCountInString(tmpl.Name) > imageStudioMaxNameRunes {
		return imageStudioBadRequest(fmt.Sprintf("模板名称不能超过 %d 个字符", imageStudioMaxNameRunes))
	}
	tmpl.Prompt = strings.TrimSpace(tmpl.Prompt)
	if tmpl.Prompt == "" {
		return imageStudioBadRequest("提示词不能为空")
	}
	if utf8.RuneCountInString(tmpl.Prompt) > imageStudioMaxPromptRunes {
		return imageStudioBadRequest(fmt.Sprintf("提示词不能超过 %d 个字符", imageStudioMaxPromptRunes))
	}
	tags, err := normalizeImageStudioTags(tmpl.Tags)
	if err != nil {
		return err
	}
	tmpl.Tags = tags
	params, _, err := normalizeImageStudioTemplateParams(tmpl.Params)
	if err != nil {
		return err
	}
	tmpl.Params = params
	return nil
}

func (s *ImageStudioService) ListTemplates(ctx context.Context, userID int64, filter ImageStudioTemplateFilter) ([]*ImageStudioTemplate, error) {
	if s == nil || s.repo == nil {
		return nil, infraerrors.New(http.StatusServiceUnavailable, "IMAGE_STUDIO_UNAVAILABLE", "image studio is unavailable")
	}
	filter.Keyword = strings.TrimSpace(filter.Keyword)
	filter.Tag = strings.TrimSpace(filter.Tag)
	switch strings.ToLower(strings.TrimSpace(filter.Sort)) {
	case "used", "name":
		filter.Sort = strings.ToLower(strings.TrimSpace(filter.Sort))
	default:
		filter.Sort = "updated"
	}
	return s.repo.ListTemplates(ctx, userID, filter)
}

func (s *ImageStudioService) CreateTemplate(ctx context.Context, userID int64, tmpl ImageStudioTemplate) (*ImageStudioTemplate, error) {
	if s == nil || s.repo == nil {
		return nil, infraerrors.New(http.StatusServiceUnavailable, "IMAGE_STUDIO_UNAVAILABLE", "image studio is unavailable")
	}
	tmpl.UserID = userID
	if err := normalizeImageStudioTemplate(&tmpl); err != nil {
		return nil, err
	}
	return s.repo.CreateTemplate(ctx, &tmpl)
}

func (s *ImageStudioService) UpdateTemplate(ctx context.Context, userID, id int64, patch ImageStudioTemplatePatch) (*ImageStudioTemplate, error) {
	if s == nil || s.repo == nil {
		return nil, infraerrors.New(http.StatusServiceUnavailable, "IMAGE_STUDIO_UNAVAILABLE", "image studio is unavailable")
	}
	existing, err := s.repo.GetTemplate(ctx, userID, id)
	if err != nil {
		return nil, err
	}
	if patch.Name != nil {
		existing.Name = *patch.Name
	}
	if patch.Prompt != nil {
		existing.Prompt = *patch.Prompt
	}
	if patch.Tags != nil {
		existing.Tags = *patch.Tags
	}
	if patch.Params != nil {
		existing.Params = *patch.Params
	}
	if patch.Favorite != nil {
		existing.Favorite = *patch.Favorite
	}
	if err := normalizeImageStudioTemplate(existing); err != nil {
		return nil, err
	}
	return s.repo.UpdateTemplate(ctx, existing)
}

func (s *ImageStudioService) DeleteTemplate(ctx context.Context, userID, id int64) error {
	if s == nil || s.repo == nil {
		return infraerrors.New(http.StatusServiceUnavailable, "IMAGE_STUDIO_UNAVAILABLE", "image studio is unavailable")
	}
	deleted, err := s.repo.DeleteTemplate(ctx, userID, id)
	if err != nil {
		return err
	}
	if !deleted {
		return ErrImageStudioTemplateNotFound
	}
	return nil
}

func (s *ImageStudioService) UseTemplate(ctx context.Context, userID, id int64) (*ImageStudioTemplate, error) {
	if s == nil || s.repo == nil {
		return nil, infraerrors.New(http.StatusServiceUnavailable, "IMAGE_STUDIO_UNAVAILABLE", "image studio is unavailable")
	}
	if _, err := s.repo.GetTemplate(ctx, userID, id); err != nil {
		return nil, err
	}
	if err := s.repo.MarkTemplateUsed(ctx, userID, id); err != nil {
		return nil, err
	}
	return s.repo.GetTemplate(ctx, userID, id)
}

// SetExecutionHandler 注入网关 HTTP 处理器，供后台 Worker 以真实路由调用网关。
func (s *ImageStudioService) SetExecutionHandler(handler http.Handler) {
	if s == nil {
		return
	}
	s.handlerMu.Lock()
	s.executionHandler = handler
	s.handlerMu.Unlock()
}

func (s *ImageStudioService) getExecutionHandler() http.Handler {
	if s == nil {
		return nil
	}
	s.handlerMu.RLock()
	defer s.handlerMu.RUnlock()
	return s.executionHandler
}
