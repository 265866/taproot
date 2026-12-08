package claude

import (
	"context"

	"github.com/265866/taproot/internal/cache"
	. "github.com/265866/taproot/internal/constant"
	"github.com/265866/taproot/internal/interfaces"
	"github.com/265866/taproot/internal/translator/translator"
	sdktranslator "github.com/265866/taproot/sdk/translator"
)

func init() {
	translator.Register(
		Claude,
		Antigravity,
		nil,
		interfaces.TranslateResponse{
			Stream:     ConvertAntigravityResponseToClaude,
			NonStream:  ConvertAntigravityResponseToClaudeNonStream,
			TokenCount: ClaudeTokenCount,
		},
	)
	sdktranslator.RegisterRequestEnvelope(sdktranslator.FormatClaude, sdktranslator.FormatAntigravity, convertClaudeRequestEnvelopeToAntigravity)
}

func convertClaudeRequestEnvelopeToAntigravity(ctx context.Context, req sdktranslator.RequestEnvelope) sdktranslator.RequestEnvelope {
	var webSearch *bool
	if req.ModelInfo != nil && req.ModelInfo.NativeCapabilities != nil {
		webSearch = req.ModelInfo.NativeCapabilities.WebSearch
	}
	req.Body, req.Err = convertClaudeRequestToAntigravityWithWebSearchContext(cache.RequireSignatureCacheScope(ctx), req.Model, req.Body, req.Stream, webSearch)
	return req
}
