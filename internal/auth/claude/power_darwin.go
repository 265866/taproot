//go:build darwin

package claude

import (
	"context"

	baseauth "github.com/265866/taproot/internal/auth"
)

// ReadClaudeSystemState reads the macOS power capabilities used by Claude OAuth renewal.
var ReadClaudeSystemState = func(ctx context.Context) ([]byte, error) {
	return baseauth.ReadMacOSSystemState(ctx)
}

func claudeRefreshReadiness(ctx context.Context) error {
	return baseauth.CheckMacOSRefreshReadiness(ctx, "Claude", ReadClaudeSystemState)
}
