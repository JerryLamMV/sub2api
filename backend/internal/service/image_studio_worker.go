package service

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"mime/multipart"
	"net"
	"net/http"
	"net/http/httptest"
	"net/textproto"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/Wei-Shaw/sub2api/internal/pkg/logger"
	"go.uber.org/zap"
)

type ImageStudioWorkerRuntime struct {
	service *ImageStudioService
}

// ProvideImageStudioWorkerRuntime 在路由组装完成后启动进程内任务 Worker。
// Worker 通过注入的 http.Handler 走真实网关路由执行任务（复用鉴权、计费、限流与故障切换）。
func ProvideImageStudioWorkerRuntime(svc *ImageStudioService, handler http.Handler) *ImageStudioWorkerRuntime {
	if svc == nil {
		return &ImageStudioWorkerRuntime{}
	}
	svc.SetExecutionHandler(handler)
	svc.StartWorkers()
	return &ImageStudioWorkerRuntime{service: svc}
}

func (r *ImageStudioWorkerRuntime) Stop() {
	if r == nil || r.service == nil {
		return
	}
	r.service.StopWorkers()
}

func (s *ImageStudioService) StartWorkers() {
	if s == nil || s.repo == nil {
		return
	}
	workers := s.configuredWorkers()
	if workers <= 0 {
		logger.L().Info("image_studio.workers_disabled", zap.Int("workers", workers))
		return
	}
	if !s.started.CompareAndSwap(false, true) {
		return
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	s.workerMu.Lock()
	s.workerStop = cancel
	s.workerDone = done
	s.workerMu.Unlock()

	var wg sync.WaitGroup
	wg.Add(1)
	go func() {
		defer wg.Done()
		s.recoveryLoop(ctx)
	}()
	for i := 0; i < workers; i++ {
		wg.Add(1)
		go func(workerID int) {
			defer wg.Done()
			s.workerLoop(ctx, workerID)
		}(i)
	}
	go func() {
		wg.Wait()
		close(done)
	}()
	logger.L().Info("image_studio.workers_started", zap.Int("workers", workers), zap.String("storage_dir", s.storageDir))
}

func (s *ImageStudioService) StopWorkers() {
	if s == nil || !s.started.Load() {
		return
	}
	s.workerMu.Lock()
	cancel := s.workerStop
	done := s.workerDone
	s.workerStop = nil
	s.workerDone = nil
	s.workerMu.Unlock()
	if cancel != nil {
		cancel()
	}
	if done != nil {
		select {
		case <-done:
		case <-time.After(5 * time.Second):
			logger.L().Warn("image_studio.workers_stop_timeout")
		}
	}
	s.started.Store(false)
}

func (s *ImageStudioService) recoveryLoop(ctx context.Context) {
	recoverOnce := func() {
		recovered, err := s.repo.MarkStaleRunningFailed(context.Background(), time.Now(), "任务执行中断（服务重启或租约过期），上游结果未知，请确认后重试")
		if err != nil {
			if ctx.Err() == nil {
				logger.L().Warn("image_studio.recovery_failed", zap.Error(err))
			}
			return
		}
		if recovered > 0 {
			logger.L().Warn("image_studio.recovered_stale_jobs", zap.Int64("count", recovered))
		}
	}
	recoverOnce()
	ticker := time.NewTicker(30 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			recoverOnce()
		}
	}
}

func (s *ImageStudioService) workerLoop(ctx context.Context, workerID int) {
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for {
		if ctx.Err() != nil {
			return
		}
		job, err := s.repo.ClaimNextQueuedJob(ctx, s.owner, time.Now().Add(s.leaseTTL()))
		if err != nil {
			if ctx.Err() == nil {
				logger.L().Warn("image_studio.claim_failed", zap.Int("worker", workerID), zap.Error(err))
			}
			select {
			case <-ctx.Done():
				return
			case <-s.wake:
			case <-ticker.C:
			}
			continue
		}
		if job == nil {
			select {
			case <-ctx.Done():
				return
			case <-s.wake:
			case <-ticker.C:
			}
			continue
		}
		s.processJob(ctx, job)
	}
}

func (s *ImageStudioService) processJob(parentCtx context.Context, job *ImageStudioJob) {
	if job == nil {
		return
	}
	startedAt := time.Now()
	ctx, cancel := context.WithTimeout(parentCtx, s.jobTimeout())
	s.jobCancelMu.Lock()
	s.jobCancels[job.ID] = cancel
	s.jobCancelMu.Unlock()
	defer func() {
		s.jobCancelMu.Lock()
		delete(s.jobCancels, job.ID)
		s.jobCancelMu.Unlock()
		cancel()
	}()

	leaseCtx, stopLease := context.WithCancel(parentCtx)
	defer stopLease()
	go s.renewLeaseLoop(leaseCtx, job.ID, s.owner)

	defer func() {
		if recovered := recover(); recovered != nil {
			logger.L().Error("image_studio.job_panicked", zap.Int64("job_id", job.ID), zap.Any("panic", recovered))
			if parentCtx.Err() == nil {
				s.completeJob(job, ImageStudioStatusFailed, "任务执行异常，请重试", "", time.Since(startedAt))
			}
		}
	}()

	assets, warning, err := s.executeJob(ctx, job)
	duration := time.Since(startedAt)
	if err != nil {
		if parentCtx.Err() != nil {
			// 服务关闭：不写终态，让租约过期后由恢复逻辑标记失败。
			return
		}
		if errors.Is(ctx.Err(), context.Canceled) {
			// 用户取消时 CancelJob 已把状态写为 canceled。
			return
		}
		if errors.Is(ctx.Err(), context.DeadlineExceeded) {
			s.completeJob(job, ImageStudioStatusFailed, "任务执行超时，上游结果未知，请确认后再重试", "", duration)
			return
		}
		s.completeJob(job, ImageStudioStatusFailed, err.Error(), "", duration)
		return
	}
	if parentCtx.Err() != nil {
		// 已保存的图片保留在磁盘/记录中；任务保持 running，由恢复逻辑处理。
		return
	}
	ok := s.completeJob(job, ImageStudioStatusSucceeded, "", warning, duration)
	if !ok && len(assets) > 0 {
		// 状态已被取消或租约失效：清理本次刚写入的资产，避免留下不可见文件。
		for _, asset := range assets {
			if deleted, delErr := s.repo.DeleteAsset(context.Background(), job.UserID, asset.ID); delErr == nil && deleted != nil {
				s.removeStorageFile(deleted.FileName)
			}
		}
	}
}

func (s *ImageStudioService) completeJob(job *ImageStudioJob, status, errorMessage, warning string, duration time.Duration) bool {
	ok, err := s.repo.CompleteJob(context.Background(), job.ID, s.owner, ImageStudioJobCompletion{
		Status:       status,
		ErrorMessage: errorMessage,
		Warning:      warning,
		DurationMS:   duration.Milliseconds(),
	})
	if err != nil {
		logger.L().Error("image_studio.complete_job_failed", zap.Int64("job_id", job.ID), zap.String("status", status), zap.Error(err))
		return false
	}
	if !ok {
		logger.L().Warn("image_studio.complete_job_lost_lease", zap.Int64("job_id", job.ID), zap.String("status", status))
	}
	return ok
}

func (s *ImageStudioService) renewLeaseLoop(ctx context.Context, jobID int64, owner string) {
	interval := s.leaseTTL() / 3
	if interval < 5*time.Second {
		interval = 5 * time.Second
	}
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			ok, err := s.repo.RenewJobLease(context.Background(), jobID, owner, time.Now().Add(s.leaseTTL()))
			if err != nil {
				logger.L().Warn("image_studio.renew_lease_failed", zap.Int64("job_id", jobID), zap.Error(err))
			} else if !ok {
				return
			}
		}
	}
}

type imageStudioUpstreamResponse struct {
	Data  []imageStudioUpstreamItem `json:"data"`
	Error *struct {
		Type    string `json:"type"`
		Message string `json:"message"`
	} `json:"error"`
}

type imageStudioUpstreamItem struct {
	B64JSON       string `json:"b64_json"`
	URL           string `json:"url"`
	Size          string `json:"size"`
	RevisedPrompt string `json:"revised_prompt"`
}

func (s *ImageStudioService) executeJob(ctx context.Context, job *ImageStudioJob) ([]ImageStudioAsset, string, error) {
	handler := s.getExecutionHandler()
	if handler == nil {
		return nil, "", fmt.Errorf("工作台任务执行器未初始化")
	}
	if s.apiKeyService == nil {
		return nil, "", fmt.Errorf("API Key 服务不可用")
	}
	apiKey, err := s.apiKeyService.GetByID(ctx, job.APIKeyID)
	if err != nil || apiKey == nil {
		return nil, "", fmt.Errorf("API Key 不存在或已被删除")
	}
	if apiKey.UserID != job.UserID {
		return nil, "", fmt.Errorf("API Key 不属于当前用户")
	}
	if !apiKey.IsActive() {
		return nil, "", fmt.Errorf("API Key 已停用")
	}
	if reason, ok := checkImageStudioAPIKeyEligibility(apiKey); !ok {
		return nil, "", fmt.Errorf("%s", reason)
	}

	payload := BuildImageStudioGatewayPayload(job)
	endpoint := "/v1/images/generations"
	var body []byte
	var contentType string
	if len(job.InputFiles) > 0 {
		endpoint = "/v1/images/edits"
		editBody, editContentType, buildErr := s.buildImageStudioMultipartBody(job, payload)
		if buildErr != nil {
			return nil, "", buildErr
		}
		body, contentType = editBody, editContentType
	} else {
		encoded, encodeErr := json.Marshal(payload)
		if encodeErr != nil {
			return nil, "", fmt.Errorf("构造生图请求失败: %w", encodeErr)
		}
		body, contentType = encoded, "application/json"
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "http://image-studio.internal"+endpoint, bytes.NewReader(body))
	if err != nil {
		return nil, "", fmt.Errorf("构造生图请求失败: %w", err)
	}
	req.Header.Set("Authorization", "Bearer "+apiKey.Key)
	req.Header.Set("Content-Type", contentType)
	req.Header.Set("User-Agent", "sub2api-image-studio/1.0")
	if ip := net.ParseIP(strings.TrimSpace(job.ClientIP)); ip != nil {
		req.RemoteAddr = net.JoinHostPort(ip.String(), "0")
	} else {
		req.RemoteAddr = "127.0.0.1:0"
	}

	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, req)
	if ctx.Err() != nil {
		return nil, "", ctx.Err()
	}
	responseBody := recorder.Body.Bytes()
	items, parseErr := parseImageStudioUpstreamResponse(recorder.Code, responseBody)
	if parseErr != nil {
		return nil, "", parseErr
	}

	var warnings []string
	assets := make([]ImageStudioAsset, 0, len(items))
	for index, item := range items {
		asset, itemWarning, saveErr := s.saveImageStudioResponseItem(ctx, job, item, index)
		if saveErr != nil {
			warnings = append(warnings, fmt.Sprintf("第 %d 张图片处理失败：%s", index+1, saveErr.Error()))
			continue
		}
		if itemWarning != "" {
			warnings = append(warnings, fmt.Sprintf("第 %d 张图片%s", index+1, itemWarning))
		}
		assets = append(assets, *asset)
	}
	if len(assets) == 0 {
		message := "上游没有返回可保存的图片"
		if len(warnings) > 0 {
			message = strings.Join(warnings, "；")
		}
		return nil, "", errors.New(message)
	}
	if expected := job.Params.Count; expected > 0 && len(assets) < expected {
		warnings = append(warnings, fmt.Sprintf("上游只返回了 %d/%d 张图片", len(assets), expected))
	}
	inserted, insertErr := s.repo.InsertAssets(ctx, job.ID, job.UserID, assets)
	if insertErr != nil {
		for _, asset := range assets {
			s.removeStorageFile(asset.FileName)
		}
		return nil, "", fmt.Errorf("保存图片记录失败: %w", insertErr)
	}
	return inserted, strings.Join(warnings, "；"), nil
}

func (s *ImageStudioService) buildImageStudioMultipartBody(job *ImageStudioJob, payload map[string]any) ([]byte, string, error) {
	var buf bytes.Buffer
	writer := multipart.NewWriter(&buf)
	fieldOrder := []string{"model", "prompt", "n", "response_format", "size", "quality", "background", "output_format"}
	for _, field := range fieldOrder {
		value, ok := payload[field]
		if !ok || value == nil {
			continue
		}
		if err := writer.WriteField(field, fmt.Sprintf("%v", value)); err != nil {
			return nil, "", fmt.Errorf("构造编辑请求失败: %w", err)
		}
	}
	for _, input := range job.InputFiles {
		data, err := s.readStorageFile(input.FileName)
		if err != nil {
			return nil, "", fmt.Errorf("读取参考图片失败: %w", err)
		}
		mime := normalizeImageStudioMime(input.MimeType)
		if mime == "" {
			mime = "image/png"
		}
		filename := fmt.Sprintf("input-%d.%s", input.Index, extensionForImageMime(mime))
		header := make(textproto.MIMEHeader)
		header.Set("Content-Disposition", fmt.Sprintf(`form-data; name="image[]"; filename="%s"`, filename))
		header.Set("Content-Type", mime)
		part, err := writer.CreatePart(header)
		if err != nil {
			return nil, "", fmt.Errorf("构造参考图片请求失败: %w", err)
		}
		if _, err := part.Write(data); err != nil {
			return nil, "", fmt.Errorf("写入参考图片请求失败: %w", err)
		}
	}
	if err := writer.Close(); err != nil {
		return nil, "", fmt.Errorf("构造编辑请求失败: %w", err)
	}
	return buf.Bytes(), writer.FormDataContentType(), nil
}

func parseImageStudioUpstreamResponse(status int, body []byte) ([]imageStudioUpstreamItem, error) {
	trimmed := bytes.TrimSpace(body)
	if len(trimmed) == 0 {
		return nil, fmt.Errorf("网关没有返回图片（HTTP %d）", status)
	}
	var parsed imageStudioUpstreamResponse
	if err := json.Unmarshal(trimmed, &parsed); err != nil {
		if status < 200 || status >= 300 {
			return nil, fmt.Errorf("HTTP %d: %s", status, truncateImageStudioText(string(trimmed), 300))
		}
		return nil, fmt.Errorf("网关没有返回图片: %s", truncateImageStudioText(string(trimmed), 200))
	}
	if parsed.Error != nil {
		message := strings.TrimSpace(parsed.Error.Message)
		if message == "" {
			message = strings.TrimSpace(parsed.Error.Type)
		}
		if message == "" {
			message = "图片生成失败"
		}
		return nil, errors.New(message)
	}
	if status < 200 || status >= 300 {
		return nil, fmt.Errorf("HTTP %d: %s", status, truncateImageStudioText(string(trimmed), 300))
	}
	if len(parsed.Data) == 0 {
		return nil, errors.New("网关没有返回图片")
	}
	return parsed.Data, nil
}

func truncateImageStudioText(value string, limit int) string {
	value = strings.TrimSpace(value)
	if limit <= 0 || utf8.RuneCountInString(value) <= limit {
		return value
	}
	runes := []rune(value)
	return string(runes[:limit]) + "…"
}

func (s *ImageStudioService) saveImageStudioResponseItem(ctx context.Context, job *ImageStudioJob, item imageStudioUpstreamItem, index int) (*ImageStudioAsset, string, error) {
	var (
		data []byte
		mime string
		err  error
	)
	switch {
	case strings.TrimSpace(item.B64JSON) != "":
		data, mime, err = decodeImageStudioBase64(item.B64JSON)
	case strings.TrimSpace(item.URL) != "":
		rawURL := strings.TrimSpace(item.URL)
		if strings.HasPrefix(strings.ToLower(rawURL), "data:") {
			data, mime, err = parseImageStudioDataURL(rawURL)
		} else if strings.HasPrefix(strings.ToLower(rawURL), "http://") || strings.HasPrefix(strings.ToLower(rawURL), "https://") {
			data, mime, err = s.downloadImageStudioURL(ctx, rawURL)
		} else {
			return nil, "", fmt.Errorf("不支持的图片地址")
		}
	default:
		return nil, "", fmt.Errorf("缺少图片数据")
	}
	if err != nil {
		return nil, "", err
	}
	if len(data) == 0 {
		return nil, "", fmt.Errorf("图片为空")
	}
	if maxBytes := s.maxAssetBytes(); maxBytes > 0 && int64(len(data)) > maxBytes {
		return nil, "", fmt.Errorf("图片超过 %d MB 上限", maxBytes>>20)
	}
	mime = normalizeImageStudioMime(mime)
	if mime == "" {
		mime = mimeTypeForOutputFormat(job.Params.OutputFormat)
	}
	if mime == "" {
		mime = "image/png"
	}
	width, height := imageStudioImageDimensions(data)
	if width <= 0 || height <= 0 {
		return nil, "", fmt.Errorf("上游返回的图片无法解码")
	}
	upscaled := false
	upscaleWarning := ""
	if job.Params.Upscale != ImageStudioUpscaleNone {
		out, outMime, outW, outH, didUpscale, upscaleErr := upscaleImageStudioAsset(data, mime, job.Params)
		if upscaleErr != nil {
			upscaleWarning = fmt.Sprintf("本地放大失败，已保留原图：%s", upscaleErr.Error())
		} else if didUpscale && len(out) > 0 {
			data, mime, width, height, upscaled = out, outMime, outW, outH, true
		}
	}
	ext := extensionForImageMime(mime)
	rel := fmt.Sprintf("assets/%d/%d-%s.%s", job.ID, index, randomShortID(8), ext)
	if writeErr := s.writeStorageFile(rel, data); writeErr != nil {
		return nil, "", fmt.Errorf("保存图片失败: %w", writeErr)
	}
	actualSize := fmt.Sprintf("%dx%d", width, height)
	asset := &ImageStudioAsset{
		JobID:         job.ID,
		UserID:        job.UserID,
		Index:         index,
		FileName:      rel,
		MimeType:      mime,
		Width:         width,
		Height:        height,
		Bytes:         int64(len(data)),
		RequestedSize: job.Params.Size,
		ActualSize:    actualSize,
		Model:         job.Model,
		Quality:       job.Params.Quality,
		OutputFormat:  ext,
		RevisedPrompt: truncateImageStudioText(item.RevisedPrompt, 4000),
		Upscaled:      upscaled,
	}
	if upscaleWarning != "" {
		logger.L().Warn("image_studio.upscale_degraded", zap.Int64("job_id", job.ID), zap.String("warning", upscaleWarning))
	}
	return asset, upscaleWarning, nil
}
