package responses

import (
	. "github.com/265866/taproot/internal/constant"
	"github.com/265866/taproot/internal/interfaces"
	sdktranslator "github.com/265866/taproot/sdk/translator"
)

func init() {
	sdktranslator.Default().RegisterModelOnlyResponse(
		sdktranslator.FromString(OpenaiResponse),
		sdktranslator.FromString(Codex),
		ConvertOpenAIResponsesRequestToCodex,
		interfaces.TranslateResponse{
			Stream:    ConvertCodexResponseToOpenAIResponses,
			NonStream: ConvertCodexResponseToOpenAIResponsesNonStream,
		},
	)
	sdktranslator.RegisterRequestDoc(
		sdktranslator.FromString(OpenaiResponse),
		sdktranslator.FromString(Codex),
		ConvertOpenAIResponsesRequestToCodexDoc,
	)
}
