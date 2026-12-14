package chat_completions

import (
	. "github.com/265866/taproot/internal/constant"
	"github.com/265866/taproot/internal/interfaces"
	"github.com/265866/taproot/internal/translator/translator"
	sdktranslator "github.com/265866/taproot/sdk/translator"
)

func init() {
	translator.Register(
		OpenAI,
		Claude,
		nil,
		interfaces.TranslateResponse{
			Stream:    ConvertClaudeResponseToOpenAI,
			NonStream: ConvertClaudeResponseToOpenAINonStream,
		},
	)
	// The envelope form receives the request context, which carries any
	// system placement policy pinned by the executor for the request.
	sdktranslator.RegisterRequestEnvelope(
		sdktranslator.FormatOpenAI,
		sdktranslator.FormatClaude,
		ConvertOpenAIRequestEnvelopeToClaude,
	)
}
