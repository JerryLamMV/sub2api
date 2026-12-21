package service

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestSecurityRedactionPolicy(t *testing.T) {
	p, err := ParseSecurityRedaction("")
	require.NoError(t, err)
	require.False(t, p.StoreFullPrompt || p.ShowFullPrompt)
	p, err = ParseSecurityRedaction(`{"version":1,"extra_keys":[" Account_Code ","account_code"]}`)
	require.NoError(t, err)
	require.Equal(t, []string{"account_code"}, p.ExtraKeys)
	for _, text := range []string{`{"ACCOUNT_CODE":"do not show"}`, "account_code=private", "account_code : private"} {
		require.Equal(t, "***", p.Mask(text))
	}
	require.Equal(t, "normal text", p.Mask("normal text"))
	for _, rule := range []string{"a.*", strings.Repeat("x", 65)} {
		bad, err := ParseSecurityRedaction(`{"version":1,"store_full_prompt":true,"extra_keys":["` + rule + `"]}`)
		require.Error(t, err)
		require.False(t, bad.StoreFullPrompt)
		require.Equal(t, "***", bad.Mask("unsafe"))
	}
}
