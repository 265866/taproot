package auth

import (
	"context"
	"net/http"
	"testing"
	"testing/synctest"

	cliproxyexecutor "github.com/265866/taproot/sdk/cliproxy/executor"
)

func TestTaprootCanceledStreamFailure(t *testing.T) {
	zeroOutput := &Error{Code: ErrorCodeTransientTransport, HTTPStatus: http.StatusBadGateway}
	for _, tc := range []struct {
		name     string
		provider string
		err      error
		want     int
	}{
		{"zero output", "aistudio", zeroOutput, 1},
		{"client canceled", "aistudio", context.Canceled, 0},
		{"ordinary 502", "aistudio", &Error{HTTPStatus: http.StatusBadGateway}, 0},
		{"transport only", "aistudio", &Error{Code: ErrorCodeTransientTransport}, 0},
		{"other provider", "devin", zeroOutput, 0},
	} {
		run := func(t *testing.T, delayed bool) {
			hook := &resultCaptureHook{}
			manager := NewManager(nil, nil, hook)
			auth := &Auth{ID: t.Name(), Provider: tc.provider, Status: StatusActive}
			if _, err := manager.Register(t.Context(), auth); err != nil {
				t.Fatal(err)
			}

			// The client has canceled after the SSE error but before the terminal chunk.
			ctx, cancel := context.WithCancel(t.Context())
			cancel()
			chunks := make(chan cliproxyexecutor.StreamChunk, 1)
			if !delayed {
				chunks <- cliproxyexecutor.StreamChunk{Err: tc.err}
				close(chunks)
			}
			stream := manager.wrapStreamResult(ctx, auth, tc.provider, "model", "model", nil, nil, chunks,
				OAuthModelAliasResult{}, false, cliproxyexecutor.Options{}, 1)
			for range stream.Chunks {
			}
			if delayed {
				chunks <- cliproxyexecutor.StreamChunk{Err: tc.err}
				close(chunks)
				synctest.Wait()
			}

			results := hook.Results()
			if len(results) != tc.want {
				t.Fatalf("got %d results, want %d", len(results), tc.want)
			}
			if tc.want == 1 && (results[0].Success || results[0].Error == nil || results[0].Error.Code != zeroOutput.Code || results[0].Error.HTTPStatus != zeroOutput.HTTPStatus) {
				t.Errorf("unexpected failure result: %+v", results[0])
			}
			current, ok := manager.GetByID(auth.ID)
			if !ok || current.Unavailable || !current.NextRetryAfter.IsZero() {
				t.Errorf("credential should remain available: %+v", current)
			}
		}
		t.Run(tc.name+"/buffered", func(t *testing.T) { run(t, false) })
		t.Run(tc.name+"/after close", func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) { run(t, true) })
		})
	}
}

func TestTaprootCanceledNonStreamAIStudioRequest(t *testing.T) {
	hook := &resultCaptureHook{}
	manager := NewManager(nil, nil, hook)
	auth := &Auth{ID: t.Name(), Provider: "aistudio", Status: StatusActive}
	if _, err := manager.Register(t.Context(), auth); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	err := &Error{Code: ErrorCodeTransientTransport, HTTPStatus: http.StatusBadGateway}
	manager.recordCanceledUpstreamCooldown(ctx, auth, auth.Provider, "model", "model", cliproxyexecutor.Options{}, err, false, 1)
	if got := len(hook.Results()); got != 0 {
		t.Fatalf("got %d results for a canceled non-streaming request, want none", got)
	}
}
