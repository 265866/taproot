package responses

import (
	"context"

	. "github.com/265866/taproot/internal/constant"
	"github.com/265866/taproot/internal/interfaces"
	"github.com/265866/taproot/internal/translator/common"
	"github.com/265866/taproot/internal/translator/translator"
	sdktranslator "github.com/265866/taproot/sdk/translator"
)

func init() {
	sdktranslator.RegisterRequestEnvelope(sdktranslator.FormatOpenAIResponse, sdktranslator.FormatOpenAI, func(ctx context.Context, req sdktranslator.RequestEnvelope) sdktranslator.RequestEnvelope {
		inline, _ := ctx.Value(common.InlineChatToolMediaKey{}).(bool)
		req.Body, req.Err = convertOpenAIResponsesRequestToOpenAIChatCompletions(req.Model, req.Body, req.Stream, inline)
		return req
	})
	translator.Register(
		OpenaiResponse,
		OpenAI,
		nil,
		interfaces.TranslateResponse{
			Stream:    ConvertOpenAIChatCompletionsResponseToOpenAIResponses,
			NonStream: ConvertOpenAIChatCompletionsResponseToOpenAIResponsesNonStream,
		},
	)
}
