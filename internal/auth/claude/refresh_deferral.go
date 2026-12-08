package claude

import baseauth "github.com/265866/taproot/internal/auth"

// ErrClaudeRefreshDeferred indicates Claude OAuth renewal should be deferred and retried later.
var ErrClaudeRefreshDeferred = baseauth.ErrRefreshDeferred
