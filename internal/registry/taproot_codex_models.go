package registry

import (
	"slices"
	"strings"
)

const taprootAstraID = "gpt-6.3-astra"

// The Codex catalog omits configuration_update on Astra 6.3. Without it,
// switching to Persistent mid-turn rewrites the effort for the entire request.
func taprootCodexAstra(models []*ModelInfo) *ModelInfo {
	for _, model := range models {
		if model == nil || !strings.EqualFold(strings.TrimSpace(model.ID), taprootAstraID) {
			continue
		}
		info := cloneModelInfo(model)
		info.ID = taprootAstraID
		info.SupportConfigurationUpdate = true
		if info.Thinking != nil && len(info.Thinking.Levels) > 0 && !slices.Contains(info.Thinking.Modes, "persistent") {
			info.Thinking.Modes = append(info.Thinking.Modes, "persistent")
		}
		if info.NativeCapabilities == nil {
			info.NativeCapabilities = &NativeCapabilities{}
		}
		if info.NativeCapabilities.WebSearch == nil {
			info.NativeCapabilities.WebSearch = boolPointer(true)
		}
		return info
	}
	return nil
}
