package service

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"image"
	"image/png"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"golang.org/x/image/draw"
	_ "golang.org/x/image/webp"
	_ "image/gif"
	_ "image/jpeg"
)

const (
	imageStudioMaxTargetDimension = 16384
	imageStudioMaxTargetPixels    = 40_000_000
	imageStudioURLDownloadTimeout = 60 * time.Second
)

func normalizeImageStudioMime(mime string) string {
	mime = strings.ToLower(strings.TrimSpace(strings.Split(mime, ";")[0]))
	switch mime {
	case "image/jpg", "image/pjpeg":
		return "image/jpeg"
	case "image/png", "image/jpeg", "image/webp", "image/gif":
		return mime
	default:
		return ""
	}
}

func extensionForImageMime(mime string) string {
	switch normalizeImageStudioMime(mime) {
	case "image/jpeg":
		return "jpg"
	case "image/webp":
		return "webp"
	case "image/gif":
		return "gif"
	default:
		return "png"
	}
}

func mimeTypeForOutputFormat(format string) string {
	switch strings.ToLower(strings.TrimSpace(format)) {
	case "jpeg", "jpg":
		return "image/jpeg"
	case "webp":
		return "image/webp"
	case "png":
		return "image/png"
	default:
		return ""
	}
}

// parseImageStudioDataURL 解析 data:<mime>;base64,<payload> 形式的图片数据。
func parseImageStudioDataURL(raw string) ([]byte, string, error) {
	raw = strings.TrimSpace(raw)
	if !strings.HasPrefix(strings.ToLower(raw), "data:") {
		return nil, "", fmt.Errorf("reference image must be a data URL")
	}
	comma := strings.Index(raw, ",")
	if comma < 0 {
		return nil, "", fmt.Errorf("invalid data URL")
	}
	meta := raw[5:comma]
	payload := raw[comma+1:]
	parts := strings.Split(meta, ";")
	declaredMime := normalizeImageStudioMime(parts[0])
	if !strings.Contains(strings.ToLower(meta), ";base64") {
		return nil, "", fmt.Errorf("only base64 data URLs are supported")
	}
	data, err := base64.StdEncoding.DecodeString(strings.TrimSpace(payload))
	if err != nil {
		data, err = base64.RawStdEncoding.DecodeString(strings.TrimSpace(payload))
	}
	if err != nil {
		return nil, "", fmt.Errorf("invalid base64 image data")
	}
	detectedMime := normalizeImageStudioMime(http.DetectContentType(data))
	mime := detectedMime
	if mime == "" {
		mime = declaredMime
	}
	return data, mime, nil
}

type preparedImageStudioInput struct {
	data     []byte
	mimeType string
}

func (s *ImageStudioService) prepareImageStudioInputs(inputs []string) ([]preparedImageStudioInput, error) {
	if len(inputs) == 0 {
		return nil, nil
	}
	maxCount := s.maxReferenceImages()
	if len(inputs) > maxCount {
		return nil, imageStudioBadRequest(fmt.Sprintf("最多可上传 %d 张参考图片", maxCount))
	}
	maxBytes := s.maxReferenceBytes()
	maxTotal := s.maxTotalReferenceBytes()
	out := make([]preparedImageStudioInput, 0, len(inputs))
	var total int64
	for index, raw := range inputs {
		data, mime, err := parseImageStudioDataURL(raw)
		if err != nil {
			return nil, imageStudioBadRequest(fmt.Sprintf("第 %d 张参考图片无效", index+1))
		}
		mime = normalizeImageStudioMime(mime)
		if mime == "" || (mime != "image/png" && mime != "image/jpeg" && mime != "image/webp") {
			return nil, imageStudioBadRequest(fmt.Sprintf("第 %d 张参考图片格式不支持（仅支持 PNG/JPEG/WebP）", index+1))
		}
		if len(data) == 0 {
			return nil, imageStudioBadRequest(fmt.Sprintf("第 %d 张参考图片为空", index+1))
		}
		if int64(len(data)) > maxBytes {
			return nil, imageStudioBadRequest(fmt.Sprintf("第 %d 张参考图片超过 %d MB", index+1, maxBytes>>20))
		}
		total += int64(len(data))
		if total > maxTotal {
			return nil, imageStudioBadRequest(fmt.Sprintf("参考图片总大小超过 %d MB", maxTotal>>20))
		}
		out = append(out, preparedImageStudioInput{data: data, mimeType: mime})
	}
	return out, nil
}

func imageStudioImageDimensions(data []byte) (int, int) {
	if len(data) == 0 {
		return 0, 0
	}
	cfg, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		return 0, 0
	}
	return cfg.Width, cfg.Height
}

func decodeImageStudioBase64(raw string) ([]byte, string, error) {
	raw = strings.TrimSpace(raw)
	if strings.HasPrefix(strings.ToLower(raw), "data:") {
		return parseImageStudioDataURL(raw)
	}
	if raw == "" {
		return nil, "", fmt.Errorf("empty image data")
	}
	data, err := base64.StdEncoding.DecodeString(raw)
	if err != nil {
		data, err = base64.RawStdEncoding.DecodeString(raw)
	}
	if err != nil {
		return nil, "", fmt.Errorf("invalid base64 image data")
	}
	mime := normalizeImageStudioMime(http.DetectContentType(data))
	return data, mime, nil
}

func (s *ImageStudioService) downloadImageStudioURL(ctx context.Context, rawURL string) ([]byte, string, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return nil, "", err
	}
	client := &http.Client{Timeout: imageStudioURLDownloadTimeout}
	resp, err := client.Do(req)
	if err != nil {
		return nil, "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, "", fmt.Errorf("download image: HTTP %d", resp.StatusCode)
	}
	limit := s.maxAssetBytes()
	body, err := io.ReadAll(io.LimitReader(resp.Body, limit+1))
	if err != nil {
		return nil, "", err
	}
	if int64(len(body)) > limit {
		return nil, "", fmt.Errorf("downloaded image exceeds %d MB", limit>>20)
	}
	mime := normalizeImageStudioMime(resp.Header.Get("Content-Type"))
	if mime == "" {
		mime = normalizeImageStudioMime(http.DetectContentType(body))
	}
	return body, mime, nil
}

func parseImageStudioSize(size string) (int, int, bool) {
	match := imageStudioSizePattern.FindStringSubmatch(strings.ToLower(strings.TrimSpace(size)))
	if match == nil {
		return 0, 0, false
	}
	width, errW := strconv.Atoi(match[1])
	height, errH := strconv.Atoi(match[2])
	if errW != nil || errH != nil || width <= 0 || height <= 0 {
		return 0, 0, false
	}
	if width > imageStudioMaxTargetDimension || height > imageStudioMaxTargetDimension ||
		int64(width)*int64(height) > imageStudioMaxTargetPixels {
		return 0, 0, false
	}
	return width, height, true
}

func fitInsideImageStudioBox(srcW, srcH, boxW, boxH int) (int, int) {
	scale := float64(boxW) / float64(srcW)
	if heightScale := float64(boxH) / float64(srcH); heightScale < scale {
		scale = heightScale
	}
	dstW := int(float64(srcW)*scale + 0.5)
	dstH := int(float64(srcH)*scale + 0.5)
	if dstW < 1 {
		dstW = 1
	}
	if dstH < 1 {
		dstH = 1
	}
	return dstW, dstH
}

// imageStudioUpscaleTarget 根据任务参数解析本地放大的目标尺寸。
// 显式比例优先查尺寸表；无比例时按档位长边（2K=2048，4K=3840）等比放大。
func imageStudioUpscaleTarget(params ImageStudioJobParams, srcW, srcH int) (int, int, bool) {
	scale := normalizeImageStudioUpscale(params.Upscale)
	if scale == "" || srcW <= 0 || srcH <= 0 {
		return 0, 0, false
	}
	targetTier := ImageStudioUpscale2K
	if scale == ImageStudioUpscale4K {
		targetTier = ImageStudioUpscale4K
	}
	aspect := strings.TrimSpace(params.AspectRatio)
	if aspect == "" {
		if derived, ok := imageStudioSizeAspect[strings.ToLower(strings.TrimSpace(params.Size))]; ok {
			aspect = derived
		}
	}
	if aspect != "" {
		if size, ok := imageStudioSizeTable[aspect][strings.ToUpper(targetTier)]; ok {
			if boxW, boxH, ok := parseImageStudioSize(size); ok {
				if srcW >= boxW && srcH >= boxH {
					return 0, 0, false
				}
				dstW, dstH := fitInsideImageStudioBox(srcW, srcH, boxW, boxH)
				if dstW <= srcW && dstH <= srcH {
					return 0, 0, false
				}
				return dstW, dstH, true
			}
		}
	}
	longSide := 2048
	if scale == ImageStudioUpscale4K {
		longSide = 3840
	}
	srcLong := srcW
	if srcH > srcLong {
		srcLong = srcH
	}
	if srcLong >= longSide {
		return 0, 0, false
	}
	if srcW >= srcH {
		dstW := longSide
		dstH := int(float64(srcH)*float64(longSide)/float64(srcW) + 0.5)
		if dstH < 1 {
			dstH = 1
		}
		return dstW, dstH, true
	}
	dstH := longSide
	dstW := int(float64(srcW)*float64(longSide)/float64(srcH) + 0.5)
	if dstW < 1 {
		dstW = 1
	}
	return dstW, dstH, true
}

// upscaleImageStudioAsset 使用本地 CatmullRom 采样把生成结果放大到目标档位，
// 输出统一编码为 PNG（保留透明通道，与 codex2api 行为一致）。
func upscaleImageStudioAsset(source []byte, mime string, params ImageStudioJobParams) (out []byte, outMime string, width, height int, upscaled bool, err error) {
	srcW, srcH := imageStudioImageDimensions(source)
	if srcW <= 0 || srcH <= 0 {
		return nil, "", 0, 0, false, fmt.Errorf("无法解码图片")
	}
	dstW, dstH, needed := imageStudioUpscaleTarget(params, srcW, srcH)
	if !needed {
		return source, normalizeImageStudioMime(mime), srcW, srcH, false, nil
	}
	if dstW > imageStudioMaxTargetDimension || dstH > imageStudioMaxTargetDimension ||
		int64(dstW)*int64(dstH) > imageStudioMaxTargetPixels {
		return nil, "", 0, 0, false, fmt.Errorf("放大目标尺寸过大")
	}
	encoded, outMime, _, _, resampleErr := resizeImageStudioBytes(source, dstW, dstH)
	if resampleErr != nil {
		return nil, "", 0, 0, false, resampleErr
	}
	return encoded, outMime, dstW, dstH, true, nil
}

func resizeImageStudioBytes(source []byte, dstW, dstH int) ([]byte, string, int, int, error) {
	srcImg, _, decodeErr := image.Decode(bytes.NewReader(source))
	if decodeErr != nil {
		return nil, "", 0, 0, fmt.Errorf("无法解码图片: %w", decodeErr)
	}
	bounds := srcImg.Bounds()
	dst := image.NewRGBA(image.Rect(0, 0, dstW, dstH))
	draw.CatmullRom.Scale(dst, dst.Bounds(), srcImg, bounds, draw.Src, nil)
	var buf bytes.Buffer
	encoder := png.Encoder{CompressionLevel: png.BestSpeed}
	if encodeErr := encoder.Encode(&buf, dst); encodeErr != nil {
		return nil, "", 0, 0, fmt.Errorf("编码放大图片失败: %w", encodeErr)
	}
	return buf.Bytes(), "image/png", dstW, dstH, nil
}

func randomShortID(n int) string {
	if n <= 0 {
		n = 8
	}
	if n > 16 {
		n = 16
	}
	buf := make([]byte, (n+1)/2)
	if _, err := rand.Read(buf); err != nil {
		return strings.ReplaceAll(fmt.Sprintf("%d", time.Now().UnixNano()), "-", "")[:minInt(n, 19)]
	}
	return hex.EncodeToString(buf)[:n]
}

func minInt(a, b int) int {
	if a < b {
		return a
	}
	return b
}
