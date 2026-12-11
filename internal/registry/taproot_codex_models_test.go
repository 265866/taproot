package registry

import (
	"slices"
	"testing"

	"github.com/MoeForge/moego/json"
)

func TestTaprootCodexModelsNotYetUpstream(t *testing.T) {
	var embedded staticModelsJSON
	if err := json.Unmarshal(embeddedModelsJSON, &embedded); err != nil {
		t.Fatal(err)
	}
	for tier, models := range map[string][]*ModelInfo{
		"free": embedded.CodexFree,
		"team": embedded.CodexTeam,
		"plus": embedded.CodexPlus,
		"pro":  embedded.CodexPro,
	} {
		if findStaticModel(models, taprootAstraID) != nil {
			t.Fatalf("upstream lists %s in codex-%s. Check plan coverage and Persistent support, then retire the fallback in WithCodexBuiltins and update DESIGN.md", taprootAstraID, tier)
		}
	}
}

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
		})
	}
}

func TestTaprootCodexAstraRemoteCatalog(t *testing.T) {
	for _, tc := range []struct {
		id     string
		levels []string
	}{
		{taprootAstraID, []string{"high"}},
		{taprootAstraID, []string{"high", "disabled"}},
		{"GPT-6.3-Astra", []string{"high"}},
		{" gpt-6.3-astra ", []string{"high", "disabled"}},
	} {
		remote := &ModelInfo{ID: tc.id, DisplayName: "remote", Thinking: &ThinkingSupport{Levels: slices.Clone(tc.levels)}}
		models := WithCodexBuiltins([]*ModelInfo{{ID: "gpt-6.2-astra"}, remote})
		count := 0
		for _, m := range models {
			if m.ID == taprootAstraID {
				count++
				if m.DisplayName != "remote" || !slices.Equal(m.Thinking.Levels, []string{"high", "disabled"}) {
					t.Errorf("unexpected remote entry: %+v", m)
				}
			}
		}
		if count != 1 || remote.ID != tc.id || !slices.Equal(remote.Thinking.Levels, tc.levels) {
			t.Fatalf("got %d entries for %q, source ID %q, source levels %v, want one entry and unchanged source", count, tc.id, remote.ID, remote.Thinking.Levels)
		}
	}
}
