package registry

import (
	"slices"
	"strings"
	"sync"

	"github.com/MoeForge/moego/json"
	log "github.com/sirupsen/logrus"
)

const taprootAstraID = "gpt-6.3-astra"

// A pinned catalog from before 6.3 replaces the embedded catalog at startup.
// Both Astra versions are available on the same Codex plans.
var taprootEmbeddedAstra = sync.OnceValue(func() *ModelInfo {
	var catalog staticModelsJSON
	if err := json.Unmarshal(embeddedModelsJSON, &catalog); err != nil {
		log.Warnf("registry: decode embedded catalog for Astra fallback: %v", err)
		return nil
	}
	return findStaticModel(catalog.CodexPro, taprootAstraID)
})

func taprootCodexAstra(models []*ModelInfo) *ModelInfo {
	var astra *ModelInfo
	hasAstra62 := false
	for _, model := range models {
		if model == nil {
			continue
		}
		id := strings.TrimSpace(model.ID)
		if strings.EqualFold(id, taprootAstraID) {
			astra = model
			break
		}
		if strings.EqualFold(id, "gpt-6.2-astra") {
			hasAstra62 = true
		}
	}
	if astra == nil && hasAstra62 {
		astra = taprootEmbeddedAstra()
	}
	if astra == nil {
		return nil
	}

	info := cloneModelInfo(astra)
	info.ID = taprootAstraID
	// Without configuration_update, switching to Persistent rewrites the
	// baseline effort for the entire request.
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
