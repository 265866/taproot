package executor

import (
	"errors"
	"testing"

	"github.com/265866/taproot/internal/codexvideo"
	"github.com/265866/taproot/internal/config"
	"github.com/265866/taproot/sdk/cliproxy/auth"
	core "github.com/265866/taproot/sdk/cliproxy/executor"
	"github.com/265866/taproot/sdk/translator"
)

func TestVideoRejectsNonSubscriptionBeforeUpload(t *testing.T) {
	ctx := codexvideo.WithFile(t.Context(), "file-control", []byte("media"))
	e := NewCodexExecutor(&config.Config{})
	for _, a := range []*auth.Auth{nil, {}, {Attributes: map[string]string{"api_key": "fake"}}, {Attributes: map[string]string{"base_url": "https://example.invalid"}, Metadata: map[string]any{"access_token": "fixture", "account_id": "example"}}} {
		_, err := e.Execute(ctx, a, core.Request{}, core.Options{SourceFormat: translator.FormatOpenAIResponse})
		if !errors.Is(err, codexvideo.ErrUnsupported) {
			t.Fatalf("expected rejection, got %v", err)
		}
	}
}
