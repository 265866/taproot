package executor

import (
	"context"
	"net/http"

	"github.com/265866/taproot/internal/runtime/executor/helps"
	sdkauth "github.com/265866/taproot/sdk/auth"
	cliproxyauth "github.com/265866/taproot/sdk/cliproxy/auth"
	log "github.com/sirupsen/logrus"
)

// Refresh refreshes xAI OAuth credentials using the stored refresh token.
func (e *XAIExecutor) Refresh(ctx context.Context, auth *cliproxyauth.Auth) (*cliproxyauth.Auth, error) {
	log.Debugf("xai executor: refresh called")
	if refreshed, handled, err := helps.RefreshAuthViaHome(ctx, e.cfg, auth); handled {
		return refreshed, err
	}
	if auth == nil {
		return nil, statusErr{code: http.StatusInternalServerError, msg: "xai executor: auth is nil"}
	}
	return sdkauth.RefreshXAI(ctx, e.cfg, auth, nil)
}
