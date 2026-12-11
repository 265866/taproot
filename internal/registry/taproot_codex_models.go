package registry

import (
	"slices"
	"strings"
)

const taprootAstraID = "gpt-6.3-astra"

// Codex sends "disabled" for Persistent mode. A remote catalog can add
// Astra before it knows that wire value. Keep its other metadata intact.
func taprootCodexAstra(models []*ModelInfo) *ModelInfo {
	hasAstra62 := false
	for _, model := range models {
		if model == nil {
			continue
		}
		// Match upsertModelInfos, which replaces entries by normalized ID.
		id := strings.ToLower(strings.TrimSpace(model.ID))
		if id == "gpt-6.2-astra" {
			hasAstra62 = true
		}
		if id != taprootAstraID {
			continue
		}
		addPersistent := model.Thinking != nil && len(model.Thinking.Levels) > 0 && !slices.Contains(model.Thinking.Levels, "disabled")
		if model.ID == taprootAstraID && !addPersistent {
			return nil
		}
		info := cloneModelInfo(model)
		info.ID = taprootAstraID
		if addPersistent {
			info.Thinking.Levels = append(info.Thinking.Levels, "disabled")
		}
		return info
	}

	// OpenAI lists both Astra versions on the same plans.
	if !hasAstra62 {
		return nil
	}
	webSearch := true
	return &ModelInfo{
		ID:                         taprootAstraID,
		Object:                     "model",
		Created:                    1797015600,
		OwnedBy:                    "openai",
		Type:                       "openai",
		DisplayName:                "GPT-6.3-Astra",
		Version:                    "gpt-6.3",
		Description:                "Our most capable and intuitive model.",
		ContextLength:              272000,
		MaxCompletionTokens:        128000,
		SupportedParameters:        []string{"tools"},
		Thinking:                   &ThinkingSupport{Levels: []string{"low", "medium", "high", "xhigh", "max", "disabled"}},
		SupportedInputModalities:   []string{"text", "image", "audio"},
		SupportedOutputModalities:  []string{"text"},
		NativeCapabilities:         &NativeCapabilities{WebSearch: &webSearch},
		SupportConfigurationUpdate: true,
	}
}
