package config

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// A save truncates the file before writing it, so a load that reads during the
// write used to parse an empty or partial file and return a config without the
// saved values. The comment block spans several pages so a partial read is
// possible as well as an empty one.
func TestLoadConfigDuringSaveSeesWholeFile(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.yaml")
	padding := strings.Repeat("# "+strings.Repeat("x", 98)+"\n", 100)
	if errWrite := os.WriteFile(path, []byte(padding+"port: 8317\nrequest-retry: 3\n"), 0o600); errWrite != nil {
		t.Fatalf("write config: %v", errWrite)
	}
	cfg, errLoad := LoadConfig(path)
	if errLoad != nil {
		t.Fatalf("LoadConfig() error = %v", errLoad)
	}

	const saves = 300
	stop := make(chan struct{})
	done := make(chan struct{})
	go func() {
		defer close(done)
		for i := 0; i < saves; i++ {
			select {
			case <-stop:
				return
			default:
			}
			cfg.Debug = i%2 == 0
			if errSave := SaveConfigPreserveComments(path, cfg); errSave != nil {
				t.Errorf("SaveConfigPreserveComments() error = %v", errSave)
				return
			}
		}
	}()
	defer func() {
		close(stop)
		<-done
	}()

	for {
		select {
		case <-done:
			return
		default:
		}
		loaded, errReload := LoadConfig(path)
		if errReload != nil {
			t.Fatalf("LoadConfig() during save error = %v", errReload)
		}
		if loaded.Port != 8317 || loaded.RequestRetry != 3 {
			t.Fatalf("LoadConfig() during save = port %d, request-retry %d; want 8317 and 3", loaded.Port, loaded.RequestRetry)
		}
	}
}
