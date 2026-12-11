package registry_test

import (
	"testing"

	"github.com/265866/taproot/internal/registry"
	"github.com/265866/taproot/internal/thinking"
	_ "github.com/265866/taproot/internal/thinking/provider/codex"
)

func TestTaprootAstraPersistentEffort(t *testing.T) {
	const model = "gpt-6.3-astra"
	info := registry.LookupStaticModelInfoByChannel(model, "codex")
	if info == nil {
		t.Fatal("Astra missing from the Codex catalog")
	}
	for _, body := range []string{
		`{"reasoning":{"effort":"disabled","context":"all_turns"}}`,
		`{"reasoning":{"effort":"xhigh"},"input":[{"type":"configuration_update","reasoning":{"effort":"disabled"}}]}`,
	} {
		got, err := thinking.ApplyThinkingWithModelInfo([]byte(body), nil, model, "openai-response", "codex", "codex", info)
		if err != nil || string(got) != body {
			t.Errorf("forward %s: got %s, error %v", body, got, err)
		}
	}
}
