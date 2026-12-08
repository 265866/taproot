package auth

import (
	"context"
	"errors"
	"net/http"

	"github.com/265866/taproot/internal/home"
	cliproxyexecutor "github.com/265866/taproot/sdk/cliproxy/executor"
	"github.com/265866/taproot/sdk/pluginapi"
)

type homeContinuityClient interface {
	SchedulerProtocol() int
	EvaluateSchedulerContinuity(context.Context, home.SchedulerContinuityQuery) (pluginapi.SchedulerContinuityResponse, bool, error)
}

// homeSchedulerContinuity delegates observation to Home while CPA retains the
// request-wide deadline, poll clock, cancellation and pre-output lifecycle.
type homeSchedulerContinuity struct {
	client  homeContinuityClient
	manager *Manager
}

func (h *homeSchedulerContinuity) HasSchedulerContinuity() bool {
	return h.client.SchedulerProtocol() >= 1
}

func (h *homeSchedulerContinuity) EvaluateSchedulerContinuity(ctx context.Context, req pluginapi.SchedulerContinuityRequest) (pluginapi.SchedulerContinuityResponse, bool, error) {
	metadata := req.Options.Metadata
	if req.CanonicalSessionID == "" {
		req.CanonicalSessionID, _ = h.manager.homeDispatchSessionIDs(cliproxyexecutor.Options{Headers: http.Header(req.Options.Headers), Metadata: metadata})
	}
	applyRound, _ := metadata["apply_retry_round_exclusions"].(bool)
	query := home.SchedulerContinuityQuery{
		Request: req, CredentialPolicy: credentialPolicyFromContext(ctx),
		RetryRound: homeRetryRoundFromMetadata(metadata), ApplyRetryRoundExclusions: applyRound,
		ExcludedAuthIDs: homeExcludedAuthIDsFromMetadata(metadata), PinnedAuthID: pinnedAuthIDFromMetadata(metadata),
	}
	query.Request.Options.Headers = homeDispatchHeaders(ctx, http.Header(req.Options.Headers))
	query.Request.Options.Metadata = nil
	query.Request.Candidates = nil
	response, handled, errEvaluate := h.client.EvaluateSchedulerContinuity(ctx, query)
	var rejected *home.SchedulerContinuityError
	if errors.As(errEvaluate, &rejected) && rejected != nil {
		if errDecode := decodeHomeDispatchError(rejected.Payload); errDecode != nil {
			return pluginapi.SchedulerContinuityResponse{}, false, errDecode
		}
		return pluginapi.SchedulerContinuityResponse{}, false, &Error{Code: "invalid_auth", Message: "Home returned a malformed continuity error", HTTPStatus: http.StatusBadGateway}
	}
	return response, handled, errEvaluate
}
