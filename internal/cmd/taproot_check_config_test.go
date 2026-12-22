package cmd

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestCheckConfigAcceptsTaprootRoutingStrategy(t *testing.T) {
	example, errRead := os.ReadFile(filepath.Join("..", "..", "examples", "taproot", "config.yaml"))
	if errRead != nil {
		t.Fatalf("read example config: %v", errRead)
	}
	for _, strategy := range []string{"soonest-reset-first", "srf"} {
		t.Run(strategy, func(t *testing.T) {
			body := strings.Replace(string(example), `strategy: "soonest-reset-first"`, `strategy: "`+strategy+`"`, 1)
			if !strings.Contains(body, `strategy: "`+strategy+`"`) {
				t.Fatal("example config no longer sets routing.strategy")
			}
			path := filepath.Join(t.TempDir(), "config.yaml")
			if errWrite := os.WriteFile(path, []byte(body), 0o600); errWrite != nil {
				t.Fatalf("write config: %v", errWrite)
			}
			report := CheckConfig(path)
			if !report.Valid {
				t.Fatalf("taproot's example config is invalid: %+v", report.Errors)
			}
			if got := report.Summary.Routing.Strategy; got != "soonest-reset-first" {
				t.Fatalf("routing strategy = %q, want soonest-reset-first", got)
			}
		})
	}
}

func TestCheckConfigStillRejectsUnknownRoutingStrategy(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.yaml")
	if errWrite := os.WriteFile(path, []byte("routing:\n  strategy: soonest\n"), 0o600); errWrite != nil {
		t.Fatalf("write config: %v", errWrite)
	}
	report := CheckConfig(path)
	for _, diag := range report.Errors {
		if diag.Code == "invalid_routing_strategy" {
			return
		}
	}
	t.Fatalf("expected invalid_routing_strategy, got %+v", report.Errors)
}
