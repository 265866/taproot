package resets

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/265866/taproot/internal/taproot/egress"
	coreauth "github.com/265866/taproot/sdk/cliproxy/auth"
	log "github.com/sirupsen/logrus"
)

// The read and the claim mirror the dashboard's web/src/services/api/claudeResetGrants.ts,
// which follows Claude Code's own client.
const (
	anthropicOrigin  = "https://api.anthropic.com"
	statusPath       = "/api/oauth/usage?cedar_ember=1&skip_spend=1"
	profilePath      = "/api/oauth/profile"
	claimProgram     = "cedar_ember"
	claudeUserAgent  = "claude-cli/2.1.280 (external, cli)"
	anthropicBeta    = "oauth-2025-04-20"
	maxResponseBytes = 1 << 20
	// readTimeout bounds a status or profile read, like the alerts module's
	// grant read. claimTimeout is the bound Claude Code uses for the claim.
	readTimeout  = 30 * time.Second
	claimTimeout = 25 * time.Second
)

var (
	grantIDPattern     = regexp.MustCompile(`^[a-z0-9_-]{1,40}$`)
	requestIDPattern   = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)
	organizationUUID   = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)
	rawNamePattern     = regexp.MustCompile(`^[a-z0-9_]{1,40}$`)
	errMalformedStatus = errors.New("malformed reset status")
)

// Grant is one reset grant as Anthropic lists it.
type Grant struct {
	ID               string
	Label            string
	ResetsTotal      int
	ResetsLeft       int
	StartsAt         time.Time
	EndsAt           time.Time
	Clears           []string
	Paused           bool
	UsableNow        bool
	UseRequiresLimit bool
	Type             string
	GivesBackWeekly  bool
	Blocking         []string
	Unavailable      string
}

// Window is one limit from the same read.
type Window struct {
	Utilization float64
	ResetsAt    time.Time
}

// Status is one account's reset-grant status and the limits that came with it.
type Status struct {
	Eligible      bool
	AtLimit       bool
	Exhausted     []string
	Grants        []Grant
	NextGrantID   string
	CooldownUntil time.Time
	// Weekly, Fable, and FiveHour come from limits[]; nil when absent.
	Weekly   *Window
	Fable    *Window
	FiveHour *Window
	// FableShare is the share of the weekly limit Fable used this week, 0..1,
	// or negative when the read did not say.
	FableShare float64
	// HasLimits is set when the read listed limits[], so a window it lacks
	// is one the account doesn't have.
	HasLimits bool
	ReadAt    time.Time
}

func (s *Status) exhausted(window string) bool {
	for _, w := range s.Exhausted {
		if w == window {
			return true
		}
	}
	return false
}

func (s *Status) grant(id string) *Grant {
	for k := range s.Grants {
		if s.Grants[k].ID == id {
			return &s.Grants[k]
		}
	}
	return nil
}

// optTime reads an optional RFC 3339 time. Absent and null are zero; any
// other value that does not parse rejects the block, as the dashboard does.
func optTime(raw json.RawMessage) (time.Time, error) {
	if len(raw) == 0 || string(raw) == "null" {
		return time.Time{}, nil
	}
	var s string
	if err := json.Unmarshal(raw, &s); err != nil {
		return time.Time{}, errMalformedStatus
	}
	t, err := time.Parse(time.RFC3339, s)
	if err != nil {
		return time.Time{}, errMalformedStatus
	}
	return t.UTC(), nil
}

func optBool(v *bool, fallback bool) bool {
	if v == nil {
		return fallback
	}
	return *v
}

func names(raw []string) []string {
	out := []string{}
	seen := map[string]bool{}
	for _, n := range raw {
		if rawNamePattern.MatchString(n) && !seen[n] {
			seen[n] = true
			out = append(out, n)
		}
	}
	return out
}

// parseStatus reads the usage response with its cedar_ember block. One
// malformed grant, a duplicate ID, or a bad time rejects the whole block,
// because a guess could spend the wrong reset.
func parseStatus(body []byte, readAt time.Time) (*Status, error) {
	var payload struct {
		CedarEmber *struct {
			Eligible      *bool           `json:"eligible"`
			AtLimit       *bool           `json:"at_limit"`
			Exhausted     []string        `json:"exhausted"`
			NextGrantID   *string         `json:"next_grant_id"`
			CooldownUntil json.RawMessage `json:"cooldown_until"`
			Grants        []struct {
				ID               string          `json:"id"`
				Label            string          `json:"label"`
				ResetsTotal      *int            `json:"resets_total"`
				ResetsLeft       *int            `json:"resets_left"`
				StartsAt         json.RawMessage `json:"starts_at"`
				EndsAt           json.RawMessage `json:"ends_at"`
				Clears           []string        `json:"clears"`
				Paused           *bool           `json:"paused"`
				UsableNow        *bool           `json:"usable_now"`
				UseRequiresLimit *bool           `json:"use_requires_limit"`
				Type             *string         `json:"type"`
				GivesBackWeekly  *bool           `json:"gives_back_weekly"`
				Blocking         []string        `json:"blocking"`
				Unavailable      *string         `json:"unavailable_reason"`
			} `json:"grants"`
		} `json:"cedar_ember"`
		Limits []struct {
			Kind     string   `json:"kind"`
			Percent  *float64 `json:"percent"`
			Precise  *float64 `json:"percent_precise"`
			ResetsAt *string  `json:"resets_at"`
			Scope    *struct {
				Model *struct {
					DisplayName string `json:"display_name"`
				} `json:"model"`
			} `json:"scope"`
		} `json:"limits"`
		Shares []struct {
			LimitIndex int      `json:"limit_index"`
			Used       *float64 `json:"used_percent_of_weekly"`
		} `json:"weekly_scoped_shares"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return nil, errMalformedStatus
	}
	block := payload.CedarEmber
	if block == nil || block.Eligible == nil {
		return nil, errMalformedStatus
	}
	st := &Status{Eligible: *block.Eligible, AtLimit: optBool(block.AtLimit, false), Exhausted: names(block.Exhausted), FableShare: -1, ReadAt: readAt.UTC()}
	var err error
	if st.CooldownUntil, err = optTime(block.CooldownUntil); err != nil {
		return nil, err
	}
	seen := map[string]bool{}
	for _, g := range block.Grants {
		if !grantIDPattern.MatchString(g.ID) || seen[g.ID] || g.ResetsTotal == nil || g.ResetsLeft == nil ||
			*g.ResetsTotal < 0 || *g.ResetsLeft < 0 || *g.ResetsLeft > *g.ResetsTotal {
			return nil, errMalformedStatus
		}
		seen[g.ID] = true
		grant := Grant{
			ID: g.ID, Label: cleanLabel(g.Label), ResetsTotal: *g.ResetsTotal, ResetsLeft: *g.ResetsLeft,
			Clears: names(g.Clears), Paused: optBool(g.Paused, false),
			// Missing usability flags take the refusing side, as in the dashboard.
			UsableNow: optBool(g.UsableNow, false), UseRequiresLimit: optBool(g.UseRequiresLimit, true),
			GivesBackWeekly: optBool(g.GivesBackWeekly, false), Blocking: names(g.Blocking),
		}
		if g.Type != nil && rawNamePattern.MatchString(*g.Type) {
			grant.Type = *g.Type
		}
		if g.Unavailable != nil && rawNamePattern.MatchString(*g.Unavailable) {
			grant.Unavailable = *g.Unavailable
		}
		if grant.StartsAt, err = optTime(g.StartsAt); err != nil {
			return nil, err
		}
		if grant.EndsAt, err = optTime(g.EndsAt); err != nil {
			return nil, err
		}
		st.Grants = append(st.Grants, grant)
	}
	if block.NextGrantID != nil && seen[*block.NextGrantID] {
		st.NextGrantID = *block.NextGrantID
	}
	fableIndex := -1
	st.HasLimits = len(payload.Limits) > 0
	for k, l := range payload.Limits {
		pct := l.Precise
		if pct == nil {
			pct = l.Percent
		}
		if pct == nil || *pct < 0 || *pct > 100 {
			continue
		}
		w := &Window{Utilization: *pct / 100}
		if l.ResetsAt != nil {
			if t, errParse := time.Parse(time.RFC3339, *l.ResetsAt); errParse == nil {
				w.ResetsAt = t.UTC()
			}
		}
		switch {
		case l.Kind == "weekly_all":
			st.Weekly = w
		case l.Kind == "session":
			st.FiveHour = w
		case l.Kind == "weekly_scoped" && l.Scope != nil && l.Scope.Model != nil && isFable(l.Scope.Model.DisplayName):
			st.Fable = w
			fableIndex = k
		}
	}
	for _, sh := range payload.Shares {
		if sh.LimitIndex == fableIndex && fableIndex >= 0 && sh.Used != nil && *sh.Used >= 0 && *sh.Used <= 100 {
			st.FableShare = *sh.Used / 100
		}
	}
	return st, nil
}

// isFable follows the ingest module's rule for the Fable limit's display name.
func isFable(name string) bool {
	name = strings.ToLower(strings.TrimSpace(name))
	return name == "fable" || strings.HasPrefix(name, "fable ")
}

func cleanLabel(s string) string {
	s = strings.Map(func(r rune) rune {
		if r < 0x20 || (r >= 0x7f && r <= 0x9f) {
			return ' '
		}
		return r
	}, s)
	s = strings.Join(strings.Fields(s), " ")
	if r := []rune(s); len(r) > 120 {
		s = string(r[:120])
	}
	return s
}

// claimAnswer is a claim's settled result. A claim without one has an
// unknown outcome and must be retried with the same request ID.
type claimAnswer struct {
	Result string
	Reason string
}

var claimResults = map[string]bool{"reset": true, "already_used": true, "not_limited": true, "cooldown": true, "ineligible": true, "unavailable": true}

// indeterminate reasons mean the server may have spent even in an answer
// that otherwise settles.
var indeterminate = map[string]bool{"stamp_indeterminate": true, "reset_unconfirmed": true}

var (
	errUnknownOutcome = errors.New("claim outcome unknown")
	// errNotSent marks a failure before the request left the machine.
	errNotSent = errors.New("not sent")
)

// client talks to Anthropic with one account's current access token.
// Refreshing the token stays with the auth manager.
type client struct {
	origin string
	proxy  *egress.Proxy
}

func (c client) do(ctx context.Context, a *coreauth.Auth, method, path string, body []byte, timeout time.Duration) (int, []byte, error) {
	token, _ := a.Metadata["access_token"].(string)
	token = strings.TrimSpace(token)
	if token == "" {
		return 0, nil, fmt.Errorf("no access token: %w", errNotSent)
	}
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	var reader io.Reader
	if body != nil {
		reader = bytes.NewReader(body)
	}
	req, err := http.NewRequestWithContext(ctx, method, c.origin+path, reader)
	if err != nil {
		return 0, nil, fmt.Errorf("build request: %v: %w", err, errNotSent)
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", claudeUserAgent)
	req.Header.Set("anthropic-beta", anthropicBeta)
	var httpClient *http.Client
	switch {
	case c.origin != anthropicOrigin:
		// The loopback development override goes direct: through a
		// configured proxy the token would leave the machine.
		httpClient = &http.Client{Transport: &http.Transport{}}
	case c.proxy != nil:
		var errProxy error
		if httpClient, errProxy = c.proxy.Client(a); errProxy != nil {
			return 0, nil, fmt.Errorf("%v: %w", errProxy, errNotSent)
		}
	default:
		httpClient = http.DefaultClient
	}
	resp, err := httpClient.Do(req)
	if err != nil {
		return 0, nil, fmt.Errorf("request: %s", withoutURL(err))
	}
	defer func() {
		if errClose := resp.Body.Close(); errClose != nil {
			log.WithError(errClose).Debug("taproot resets: close body")
		}
	}()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, maxResponseBytes))
	if err != nil {
		return resp.StatusCode, nil, fmt.Errorf("read response: %w", err)
	}
	return resp.StatusCode, raw, nil
}

func (c client) readStatus(ctx context.Context, a *coreauth.Auth, now func() time.Time) (*Status, error) {
	code, body, err := c.do(ctx, a, http.MethodGet, statusPath, nil, readTimeout)
	if err != nil {
		return nil, err
	}
	if code != http.StatusOK {
		return nil, fmt.Errorf("usage endpoint status %d", code)
	}
	return parseStatus(body, now())
}

func (c client) readOrganization(ctx context.Context, a *coreauth.Auth) (string, error) {
	code, body, err := c.do(ctx, a, http.MethodGet, profilePath, nil, readTimeout)
	if err != nil {
		return "", err
	}
	if code != http.StatusOK {
		return "", fmt.Errorf("profile endpoint status %d", code)
	}
	var payload struct {
		Organization *struct {
			UUID string `json:"uuid"`
		} `json:"organization"`
	}
	if err := json.Unmarshal(body, &payload); err != nil || payload.Organization == nil || !organizationUUID.MatchString(payload.Organization.UUID) {
		return "", errors.New("profile response has no organization")
	}
	return strings.ToLower(payload.Organization.UUID), nil
}

// claim sends one claim. Only a 2xx whose body carries a known result
// settles it, as in Claude Code; every other answer may have spent and
// returns errUnknownOutcome.
func (c client) claim(ctx context.Context, a *coreauth.Auth, organization, grantID, requestID string) (claimAnswer, error) {
	if !organizationUUID.MatchString(organization) || !grantIDPattern.MatchString(grantID) || !requestIDPattern.MatchString(requestID) {
		return claimAnswer{}, fmt.Errorf("refusing to claim with a malformed organization, grant, or request ID: %w", errNotSent)
	}
	body, err := json.Marshal(map[string]string{"program": claimProgram, "grant_id": grantID, "request_id": requestID})
	if err != nil {
		return claimAnswer{}, err
	}
	code, raw, err := c.do(ctx, a, http.MethodPost, "/api/organizations/"+organization+"/reset_rate_limits", body, claimTimeout)
	if errors.Is(err, errNotSent) {
		return claimAnswer{}, err
	}
	if err != nil {
		log.WithError(err).Info("taproot resets: claim sent without an answer")
		return claimAnswer{}, errUnknownOutcome
	}
	var payload struct {
		Result string `json:"result"`
		Reason string `json:"reason"`
	}
	if json.Unmarshal(raw, &payload) != nil || code < 200 || code >= 300 || !claimResults[payload.Result] || indeterminate[payload.Reason] {
		log.WithField("status", code).Info("taproot resets: claim answer did not settle it")
		return claimAnswer{}, errUnknownOutcome
	}
	reason := ""
	if rawNamePattern.MatchString(payload.Reason) {
		reason = payload.Reason
	}
	return claimAnswer{Result: payload.Result, Reason: reason}, nil
}

// withoutURL drops the URL from a transport error, which could carry the
// organization ID.
func withoutURL(err error) string {
	var u interface{ Unwrap() error }
	if errors.As(err, &u) {
		if inner := u.Unwrap(); inner != nil {
			return inner.Error()
		}
	}
	return err.Error()
}
