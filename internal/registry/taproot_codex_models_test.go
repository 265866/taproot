package registry

import (
	"slices"
	"testing"
)

func TestTaprootCodexAstraPlans(t *testing.T) {
	for _, tier := range []struct {
		name   string
		models []*ModelInfo
		want   bool
	}{
		{"free", GetCodexFreeModels(), false},
		{"team", GetCodexTeamModels(), true},
		{"plus", GetCodexPlusModels(), true},
		{"pro", GetCodexProModels(), true},
		{"pinned before 6.3", WithCodexBuiltins([]*ModelInfo{{ID: " GPT-6.2-Astra "}}), true},
		{"pinned without Astra", WithCodexBuiltins([]*ModelInfo{{ID: "gpt-6-luna"}}), false},
	} {
		t.Run(tier.name, func(t *testing.T) {
			info := findStaticModel(tier.models, "gpt-6.3-astra")
			if (info != nil) != tier.want {
				t.Fatalf("Astra listed = %v, want %v", info != nil, tier.want)
			}
			if info == nil {
				return
			}
			if info.ContextLength != 272000 || info.MaxCompletionTokens != 128000 || !info.SupportConfigurationUpdate {
				t.Errorf("unexpected Astra metadata: %+v", info)
			}
			if info.Thinking == nil || !slices.Contains(info.Thinking.Levels, "xhigh") {
				t.Errorf("missing xhigh effort: %+v", info.Thinking)
			}
			if info.Thinking == nil || !slices.Contains(info.Thinking.Modes, "persistent") {
				t.Errorf("missing Persistent mode: %+v", info.Thinking)
			}
			if info.NativeCapabilities == nil || info.NativeCapabilities.WebSearch == nil || !*info.NativeCapabilities.WebSearch {
				t.Error("missing native web search")
			}
		})
	}
}

func TestTaprootCodexAstraRemoteCatalog(t *testing.T) {
	for _, tc := range []struct {
		id    string
		modes []string
	}{
		{taprootAstraID, nil},
		{"GPT-6.3-Astra", []string{"ultra"}},
		{" gpt-6.3-astra ", []string{"ultra", "persistent"}},
	} {
		remote := &ModelInfo{
			ID: tc.id, DisplayName: "remote",
			Thinking:           &ThinkingSupport{Levels: []string{"high"}, Modes: slices.Clone(tc.modes)},
			NativeCapabilities: &NativeCapabilities{WebSearch: boolPointer(false)},
		}
		models := WithCodexBuiltins([]*ModelInfo{{ID: "gpt-6.2-astra"}, remote})
		count := 0
		for _, m := range models {
			if m.ID != taprootAstraID {
				continue
			}
			count++
			if m.DisplayName != "remote" || !m.SupportConfigurationUpdate || *m.NativeCapabilities.WebSearch {
				t.Errorf("unexpected remote entry: %+v", m)
			}
			wantModes := []string{"persistent"}
			if len(tc.modes) > 0 {
				wantModes = []string{"ultra", "persistent"}
			}
			if !slices.Equal(m.Thinking.Levels, []string{"high"}) || !slices.Equal(m.Thinking.Modes, wantModes) {
				t.Errorf("unexpected thinking support: %+v", m.Thinking)
			}
		}
		if count != 1 || remote.ID != tc.id || remote.SupportConfigurationUpdate || !slices.Equal(remote.Thinking.Modes, tc.modes) {
			t.Fatalf("got %d entries for %q, source %+v, want one entry and unchanged source", count, tc.id, remote)
		}
	}
}
