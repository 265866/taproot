package diff

import (
	"slices"
	"testing"

	"github.com/265866/taproot/internal/config"
	sdkconfig "github.com/265866/taproot/sdk/config"
)

func TestBuildConfigChangeDetailsCooldownStatusCode(t *testing.T) {
	oldCfg := &config.Config{
		SDKConfig: sdkconfig.SDKConfig{
			CooldownStatusCode: 0,
		},
	}
	newCfg := &config.Config{
		SDKConfig: sdkconfig.SDKConfig{
			CooldownStatusCode: 529,
		},
	}

	details := BuildConfigChangeDetails(oldCfg, newCfg)
	if !slices.Contains(details, "cooldown-status-code: 0 -> 529") {
		t.Fatalf("BuildConfigChangeDetails() = %v, want entry %q", details, "cooldown-status-code: 0 -> 529")
	}

	unchanged := BuildConfigChangeDetails(newCfg, newCfg)
	if slices.Contains(unchanged, "cooldown-status-code: 529 -> 529") {
		t.Fatalf("BuildConfigChangeDetails(unchanged) unexpectedly reported cooldown-status-code: %v", unchanged)
	}
}
