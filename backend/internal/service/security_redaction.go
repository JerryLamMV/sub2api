package service

import (
	"context"
	"encoding/json"
	"errors"
	"regexp"
	"strings"

	infraerrors "github.com/Wei-Shaw/sub2api/internal/pkg/errors"
)

const SettingKeySecurityRedaction = "security_redaction_policy"

type SecurityRedaction struct {
	Version         int      `json:"version"`
	ExtraKeys       []string `json:"extra_keys"`
	StoreFullPrompt bool     `json:"store_full_prompt"`
	ShowFullPrompt  bool     `json:"show_full_prompt_to_super_admin"`
	invalid         bool
}

var securityFieldName = regexp.MustCompile(`^[a-zA-Z0-9_.-]{1,64}$`)

func ClosedSecurityRedaction() SecurityRedaction { return SecurityRedaction{invalid: true} }

func ParseSecurityRedaction(raw string) (SecurityRedaction, error) {
	p := SecurityRedaction{Version: 1, ExtraKeys: []string{}}
	if raw == "" {
		return p, nil
	}
	var input SecurityRedaction
	if json.Unmarshal([]byte(raw), &input) != nil || input.Version != 1 || len(input.ExtraKeys) > 64 {
		return SecurityRedaction{invalid: true}, infraerrors.BadRequest("INVALID_REDACTION_POLICY", "Expected version 1 and at most 64 fields")
	}
	seen := map[string]bool{}
	for _, key := range input.ExtraKeys {
		key = strings.ToLower(strings.TrimSpace(key))
		if !securityFieldName.MatchString(key) {
			return SecurityRedaction{invalid: true}, infraerrors.BadRequest("INVALID_REDACTION_KEY", "Use 1-64 letters, digits, underscores, dots or hyphens per field")
		}
		if !seen[key] {
			p.ExtraKeys = append(p.ExtraKeys, key)
			seen[key] = true
		}
	}
	p.StoreFullPrompt = input.StoreFullPrompt
	p.ShowFullPrompt = input.ShowFullPrompt
	return p, nil
}

// Withhold the entire excerpt: truncated JSON and multiline secrets have no reliable value delimiter.
func (p SecurityRedaction) Mask(text string) string {
	if text == "" {
		return ""
	}
	if p.invalid {
		return "***"
	}
	if len(p.ExtraKeys) > 0 {
		lower := strings.ToLower(text)
		for _, key := range p.ExtraKeys {
			if strings.Contains(lower, key) {
				return "***"
			}
		}
	}
	return text
}

func readSecurityRedaction(ctx context.Context, repo SettingRepository) (SecurityRedaction, error) {
	raw, err := repo.GetValue(ctx, SettingKeySecurityRedaction)
	if err != nil && !errors.Is(err, ErrSettingNotFound) {
		return SecurityRedaction{invalid: true}, err
	}
	return ParseSecurityRedaction(raw)
}

func (s *SettingService) SecurityRedaction(ctx context.Context) (SecurityRedaction, error) {
	return readSecurityRedaction(ctx, s.settingRepo)
}

func (s *SettingService) SaveSecurityRedaction(ctx context.Context, raw string) (SecurityRedaction, error) {
	p, err := ParseSecurityRedaction(raw)
	if err != nil {
		return p, err
	}
	encoded, err := json.Marshal(p)
	if err != nil {
		return p, err
	}
	return p, s.settingRepo.Set(ctx, SettingKeySecurityRedaction, string(encoded))
}
