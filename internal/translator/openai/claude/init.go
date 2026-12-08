package claude

import (
	"context"

	. "github.com/265866/taproot/internal/constant"
	"github.com/265866/taproot/internal/interfaces"
	"github.com/265866/taproot/internal/translator/common"
	"github.com/265866/taproot/internal/translator/translator"
	sdktranslator "github.com/265866/taproot/sdk/translator"
)

func init() {
	sdktranslator.RegisterRequestEnvelope(sdktranslator.FormatClaude, sdktranslator.FormatOpenAI, func(ctx context.Context, req sdktranslator.RequestEnvelope) sdktranslator.RequestEnvelope {
		inline, _ := ctx.Value(common.InlineChatToolMediaKey{}).(bool)
		req.Body, req.Err = convertClaudeRequestToOpenAI(req.Model, req.Body, req.Stream, false, inline)
		return req
	})
	translator.Register(
		Claude,
		OpenAI,
		nil,
		interfaces.TranslateResponse{
			Stream:     ConvertOpenAIResponseToClaude,
			NonStream:  ConvertOpenAIResponseToClaudeNonStream,
			TokenCount: ClaudeTokenCount,
		},
	)
}
