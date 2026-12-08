package resets

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/265866/taproot/internal/taproot/status"
	coreauth "github.com/265866/taproot/sdk/cliproxy/auth"
	"github.com/gin-gonic/gin"
	log "github.com/sirupsen/logrus"
)

// Routes registers the endpoints under the taproot API group.
func (s *Service) Routes(r *gin.RouterGroup) {
	r.GET("/resets", s.handleGet)
	r.PUT("/resets/settings", s.handleSettings)
	r.PUT("/resets/choices", s.handleChoice)
	r.POST("/resets/refresh", s.handleRefresh)
	r.POST("/resets/claim", s.handleClaim)
}

func writeError(c *gin.Context, code int, errCode, message string) {
	c.AbortWithStatusJSON(code, gin.H{"error": gin.H{"code": errCode, "message": message}})
}

func internalError(c *gin.Context, err error) {
	log.WithError(err).WithField("path", c.FullPath()).Error("taproot resets: request failed")
	writeError(c, http.StatusInternalServerError, "internal_error", "internal error")
}

// decodeStrict reads a JSON body and refuses unknown fields, as taproot.yaml does.
func decodeStrict(c *gin.Context, v any) bool {
	dec := json.NewDecoder(http.MaxBytesReader(c.Writer, c.Request.Body, 1<<16))
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		writeError(c, http.StatusBadRequest, "invalid_body", "body: "+err.Error())
		return false
	}
	if dec.More() {
		writeError(c, http.StatusBadRequest, "invalid_body", "body: want one JSON object")
		return false
	}
	return true
}

func timeJSON(t time.Time) *string {
	if t.IsZero() {
		return nil
	}
	v := t.UTC().Format(time.RFC3339)
	return &v
}

func numberJSON(v float64) *float64 {
	if v < 0 || math.IsNaN(v) || math.IsInf(v, 0) {
		return nil
	}
	v = math.Round(v*1000) / 1000
	return &v
}

type settingsJSON struct {
	Mode          string  `json:"mode"`
	Backstop      bool    `json:"backstop"`
	MarginMinutes int     `json:"marginMinutes"`
	LeadMinutes   int     `json:"leadMinutes"`
	MinRefill     float64 `json:"minRefill"`
	DailyCap      int     `json:"dailyCap"`
}

func settingsOut(st Settings) settingsJSON {
	return settingsJSON{Mode: st.Mode, Backstop: st.Backstop, MarginMinutes: int(st.Margin / time.Minute), LeadMinutes: int(st.Lead / time.Minute),
		MinRefill: st.MinRefill, DailyCap: st.DailyCap}
}

type choiceJSON struct {
	Mode    string  `json:"mode"`
	Until   *string `json:"until"`
	Default bool    `json:"default"`
}

func choiceOut(c Choice) choiceJSON {
	return choiceJSON{Mode: c.Mode, Until: timeJSON(c.Until), Default: c.Default}
}

type grantJSON struct {
	ID               string     `json:"id"`
	Label            string     `json:"label"`
	Kind             string     `json:"kind"`
	Automatable      bool       `json:"automatable"`
	ResetsLeft       int        `json:"resetsLeft"`
	EndsAt           *string    `json:"endsAt"`
	UsableNow        bool       `json:"usableNow"`
	UseRequiresLimit bool       `json:"useRequiresLimit"`
	Paused           bool       `json:"paused"`
	Next             bool       `json:"next"`
	Refill           *float64   `json:"refill"`
	Usable           *float64   `json:"usable"`
	AtRisk           bool       `json:"atRisk"`
	Choice           choiceJSON `json:"choice"`
	BlockedReason    *string    `json:"blockedReason"`
}

type weeklyJSON struct {
	Utilization float64 `json:"utilization"`
	ResetsAt    *string `json:"resetsAt"`
}

type readJSON struct {
	At    *string `json:"at"`
	Error *string `json:"error"`
}

type accountJSON struct {
	AuthIndex     string      `json:"authIndex"`
	Label         string      `json:"label"`
	Email         string      `json:"email"`
	State         string      `json:"state"`
	Weekly        *weeklyJSON `json:"weekly"`
	FillHours     *float64    `json:"fillHours"`
	Read          readJSON    `json:"read"`
	CooldownUntil *string     `json:"cooldownUntil"`
	Grants        []grantJSON `json:"grants"`
}

type providerJSON struct {
	Provider    string        `json:"provider"`
	BurnPerHour *float64      `json:"burnPerHour"`
	Accounts    []accountJSON `json:"accounts"`
}

type candidateJSON struct {
	AuthIndex string `json:"authIndex"`
	GrantID   string `json:"grantId"`
}

type planJSON struct {
	State     string         `json:"state"`
	Line      string         `json:"line"`
	Candidate *candidateJSON `json:"candidate"`
}

type historyJSON struct {
	ID         int64    `json:"id"`
	At         string   `json:"at"`
	AuthIndex  string   `json:"authIndex"`
	Label      string   `json:"label"`
	GrantID    string   `json:"grantId"`
	GrantLabel string   `json:"grantLabel"`
	Trigger    string   `json:"trigger"`
	DryRun     bool     `json:"dryRun"`
	State      string   `json:"state"`
	Result     string   `json:"result"`
	Reason     string   `json:"reason"`
	Refill     *float64 `json:"refill"`
	Detail     string   `json:"detail"`
}

type resetsJSON struct {
	Settings  settingsJSON   `json:"settings"`
	Plan      planJSON       `json:"plan"`
	Providers []providerJSON `json:"providers"`
	History   []historyJSON  `json:"history"`
	At        string         `json:"at"`
}

func (s *Service) ready(c *gin.Context) bool {
	s.mu.Lock()
	loaded := s.loaded
	s.mu.Unlock()
	if !loaded {
		writeError(c, http.StatusServiceUnavailable, "not_ready", "resets are still loading; see the server log if this persists")
		return false
	}
	return true
}

// snapshot builds the page's view: the plan as it stands, without spending.
func (s *Service) snapshot(c *gin.Context) (resetsJSON, error) {
	ctx := c.Request.Context()
	now := s.now()
	in, err := s.input(ctx, now)
	if err != nil {
		return resetsJSON{}, err
	}
	plan := Decide(in)
	out := resetsJSON{Settings: settingsOut(in.Settings), At: now.UTC().Format(time.RFC3339), History: []historyJSON{}}
	out.Plan = planJSON{State: plan.State, Line: plan.Line}
	if cand := plan.Fire; cand != nil {
		out.Plan.Candidate = &candidateJSON{AuthIndex: cand.AuthIndex, GrantID: cand.GrantID}
	} else if plan.Next != nil {
		out.Plan.Candidate = &candidateJSON{AuthIndex: plan.Next.AuthIndex, GrantID: plan.Next.GrantID}
	}

	byIndex := map[string]Account{}
	for _, a := range in.Accounts {
		byIndex[a.AuthIndex] = a
	}
	auths := s.claudeAuths()
	classified := status.Classify(auths, nil, now)
	emails := map[string]string{}
	for _, a := range classified {
		emails[a.AuthIndex] = a.Email
	}
	s.mu.Lock()
	reads := map[string]readResult{}
	for k, v := range s.reads {
		reads[k] = v
	}
	s.mu.Unlock()
	provider := providerJSON{Provider: "claude", BurnPerHour: numberJSON(in.Burn), Accounts: []accountJSON{}}
	if in.Burn <= 0 {
		provider.BurnPerHour = nil
	}
	for _, a := range in.Accounts {
		aj := accountJSON{AuthIndex: a.AuthIndex, Label: a.Label, Email: emails[a.AuthIndex], State: a.State, FillHours: numberJSON(a.FillHours), Grants: []grantJSON{}}
		if a.Weekly != nil {
			aj.Weekly = &weeklyJSON{Utilization: a.Weekly.Utilization, ResetsAt: timeJSON(a.Weekly.ResetsAt)}
		}
		if r, ok := reads[a.AuthIndex]; ok {
			if a.Status != nil {
				aj.Read.At = timeJSON(a.Status.ReadAt)
			}
			if r.err != "" {
				msg := r.err
				aj.Read.Error = &msg
			}
		}
		if a.Status != nil {
			if a.Status.CooldownUntil.After(now) {
				aj.CooldownUntil = timeJSON(a.Status.CooldownUntil)
			}
			for _, g := range a.Status.Grants {
				v := plan.Grants[grantKey(a.AuthIndex, g.ID)]
				gj := grantJSON{ID: g.ID, Label: g.Label, Kind: v.Kind, Automatable: v.Automatable, ResetsLeft: g.ResetsLeft, EndsAt: timeJSON(g.EndsAt),
					UsableNow: g.UsableNow, UseRequiresLimit: g.UseRequiresLimit, Paused: g.Paused, Next: v.Next,
					Refill: numberJSON(v.Refill), Usable: numberJSON(v.Usable), AtRisk: v.AtRisk && g.ResetsLeft > 0, Choice: choiceOut(v.Choice)}
				if v.Blocked != "" {
					blocked := v.Blocked
					gj.BlockedReason = &blocked
				}
				aj.Grants = append(aj.Grants, gj)
			}
		}
		provider.Accounts = append(provider.Accounts, aj)
	}
	sort.SliceStable(provider.Accounts, func(x, y int) bool { return provider.Accounts[x].Label < provider.Accounts[y].Label })
	out.Providers = []providerJSON{provider}

	claims, err := s.repo.recentClaims(ctx, historyLimit)
	if err != nil {
		return resetsJSON{}, err
	}
	for _, cl := range claims {
		out.History = append(out.History, historyJSON{ID: cl.ID, At: cl.CreatedAt.UTC().Format(time.RFC3339), AuthIndex: cl.AuthIndex, Label: cl.AccountLabel,
			GrantID: cl.GrantID, GrantLabel: cl.GrantLabel, Trigger: cl.Trigger, DryRun: cl.DryRun, State: cl.State, Result: cl.Result,
			Reason: cl.Reason, Refill: numberJSON(cl.Refill), Detail: cl.Detail})
	}
	return out, nil
}

func (s *Service) handleGet(c *gin.Context) {
	if !s.ready(c) {
		return
	}
	out, err := s.snapshot(c)
	if err != nil {
		internalError(c, err)
		return
	}
	c.JSON(http.StatusOK, out)
}

func (s *Service) handleSettings(c *gin.Context) {
	if !s.ready(c) {
		return
	}
	var body struct {
		Mode          *string  `json:"mode"`
		Backstop      *bool    `json:"backstop"`
		MarginMinutes *int     `json:"marginMinutes"`
		LeadMinutes   *int     `json:"leadMinutes"`
		MinRefill     *float64 `json:"minRefill"`
		DailyCap      *int     `json:"dailyCap"`
	}
	if !decodeStrict(c, &body) {
		return
	}
	// One save at a time, so two overlapping saves can't each start from the
	// same settings and lose the other's change.
	s.settingsMu.Lock()
	defer s.settingsMu.Unlock()
	s.mu.Lock()
	next := s.settings
	s.mu.Unlock()
	if body.Mode != nil {
		if *body.Mode != ModeOff && *body.Mode != ModeDryRun && *body.Mode != ModeLive {
			writeError(c, http.StatusBadRequest, "invalid_body", `mode: want "off", "dry_run", or "live"`)
			return
		}
		next.Mode = *body.Mode
	}
	if body.Backstop != nil {
		next.Backstop = *body.Backstop
	}
	if body.MarginMinutes != nil {
		if *body.MarginMinutes < 0 || *body.MarginMinutes > 720 {
			writeError(c, http.StatusBadRequest, "invalid_body", "marginMinutes: want 0 to 720")
			return
		}
		next.Margin = time.Duration(*body.MarginMinutes) * time.Minute
	}
	if body.LeadMinutes != nil {
		if *body.LeadMinutes < 1 || *body.LeadMinutes > 60 {
			writeError(c, http.StatusBadRequest, "invalid_body", "leadMinutes: want 1 to 60")
			return
		}
		next.Lead = time.Duration(*body.LeadMinutes) * time.Minute
	}
	if body.MinRefill != nil {
		if math.IsNaN(*body.MinRefill) || *body.MinRefill < 0 || *body.MinRefill > 1 {
			writeError(c, http.StatusBadRequest, "invalid_body", "minRefill: want 0 to 1")
			return
		}
		next.MinRefill = *body.MinRefill
	}
	if body.DailyCap != nil {
		if *body.DailyCap < 0 || *body.DailyCap > 10 {
			writeError(c, http.StatusBadRequest, "invalid_body", "dailyCap: want 0 to 10")
			return
		}
		next.DailyCap = *body.DailyCap
	}
	if err := s.repo.saveSettings(c.Request.Context(), next, s.now()); err != nil {
		internalError(c, err)
		return
	}
	s.mu.Lock()
	prev := s.settings
	s.settings = next
	s.mu.Unlock()
	if prev.Mode != next.Mode {
		log.WithFields(log.Fields{"from": prev.Mode, "to": next.Mode}).Info("taproot resets: mode changed")
	}
	s.signal()
	c.JSON(http.StatusOK, gin.H{"settings": settingsOut(next)})
}

func (s *Service) handleChoice(c *gin.Context) {
	if !s.ready(c) {
		return
	}
	var body struct {
		AuthIndex string  `json:"authIndex"`
		GrantID   string  `json:"grantId"`
		Mode      string  `json:"mode"`
		Until     *string `json:"until"`
	}
	if !decodeStrict(c, &body) {
		return
	}
	if !grantIDPattern.MatchString(body.GrantID) || strings.TrimSpace(body.AuthIndex) == "" {
		writeError(c, http.StatusBadRequest, "invalid_body", "want authIndex and a grantId")
		return
	}
	if s.findAuth(body.AuthIndex) == nil {
		writeError(c, http.StatusNotFound, "not_found", "no Claude credential has that auth index")
		return
	}
	now := s.now()
	key := grantKey(body.AuthIndex, body.GrantID)
	if body.Mode == "default" {
		if err := s.repo.deleteChoice(c.Request.Context(), body.AuthIndex, body.GrantID); err != nil {
			internalError(c, err)
			return
		}
		s.mu.Lock()
		delete(s.choices, key)
		kind := kindOther
		if st := s.statuses[body.AuthIndex]; st != nil {
			if g := st.grant(body.GrantID); g != nil {
				kind = KindOf(*g)
			}
		}
		s.mu.Unlock()
		s.signal()
		c.JSON(http.StatusOK, gin.H{"choice": choiceOut(DefaultChoice(kind))})
		return
	}
	if body.Mode != ChoiceHold && body.Mode != ChoiceUseWhenOut {
		writeError(c, http.StatusBadRequest, "invalid_body", `mode: want "hold", "use_when_out", or "default"`)
		return
	}
	choice := Choice{Mode: body.Mode}
	if body.Until != nil && *body.Until != "" {
		until, err := time.Parse(time.RFC3339, *body.Until)
		if err != nil || !until.After(now) || until.Sub(now) > 31*24*time.Hour {
			writeError(c, http.StatusBadRequest, "invalid_body", "until: want an RFC 3339 time within the next 31 days")
			return
		}
		if body.Mode != ChoiceUseWhenOut {
			writeError(c, http.StatusBadRequest, "invalid_body", "until applies only to use_when_out")
			return
		}
		choice.Until = until.UTC()
	}
	if err := s.repo.saveChoice(c.Request.Context(), body.AuthIndex, body.GrantID, choice, now); err != nil {
		internalError(c, err)
		return
	}
	s.mu.Lock()
	s.choices[key] = storedChoice{Choice: choice, AuthIndex: body.AuthIndex, GrantID: body.GrantID}
	s.mu.Unlock()
	s.signal()
	c.JSON(http.StatusOK, gin.H{"choice": choiceOut(choice)})
}

// handleRefresh reads every Claude account's grants now.
func (s *Service) handleRefresh(c *gin.Context) {
	if !s.ready(c) {
		return
	}
	now := s.now()
	s.mu.Lock()
	wait := manualRefreshGap - now.Sub(s.refreshAt)
	if wait <= 0 {
		s.refreshAt = now
	}
	s.mu.Unlock()
	if wait > 0 {
		seconds := int(math.Ceil(wait.Seconds()))
		c.Header("Retry-After", strconv.Itoa(seconds))
		c.AbortWithStatusJSON(http.StatusTooManyRequests, gin.H{"error": gin.H{"code": "rate_limited",
			"message": fmt.Sprintf("resets were read moments ago; try again in %ds", seconds), "retryAfter": seconds}})
		return
	}
	for _, a := range s.claudeAuths() {
		if a.Disabled || a.Status == coreauth.StatusDisabled || a.RequiresSignIn {
			continue
		}
		s.readOne(c.Request.Context(), a)
	}
	s.signal()
	out, err := s.snapshot(c)
	if err != nil {
		internalError(c, err)
		return
	}
	c.JSON(http.StatusOK, out)
}

var errClaimInFlight = errors.New("claim in flight")

// handleClaim sends a claim the dashboard's Redeem button asked for, with
// the dashboard's request ID, so manual and automatic claims share one
// journal and never overlap.
func (s *Service) handleClaim(c *gin.Context) {
	if !s.ready(c) {
		return
	}
	var body struct {
		AuthIndex string `json:"authIndex"`
		GrantID   string `json:"grantId"`
		RequestID string `json:"requestId"`
	}
	if !decodeStrict(c, &body) {
		return
	}
	if !grantIDPattern.MatchString(body.GrantID) || !requestIDPattern.MatchString(body.RequestID) || strings.TrimSpace(body.AuthIndex) == "" {
		writeError(c, http.StatusBadRequest, "invalid_body", "want authIndex, a grantId, and a requestId")
		return
	}
	a := s.findAuth(body.AuthIndex)
	if a == nil {
		writeError(c, http.StatusNotFound, "not_found", "no Claude credential has that auth index")
		return
	}
	// The claim and its journal writes outlive the request: a browser that
	// goes away mid-claim must not leave a sent claim unrecorded.
	ctx := context.WithoutCancel(c.Request.Context())
	if !s.fireMu.TryLock() {
		writeError(c, http.StatusConflict, "claim_in_flight", "taproot is sending another claim right now; try again in a minute")
		return
	}
	defer s.fireMu.Unlock()
	rec, existing, err := s.manualRecord(c, a, body.AuthIndex, body.GrantID, body.RequestID)
	if errors.Is(err, errClaimInFlight) {
		writeError(c, http.StatusConflict, "claim_in_flight", "taproot is redeeming a reset on this account right now; try again in a minute")
		return
	}
	if err != nil {
		if c.IsAborted() {
			return
		}
		internalError(c, err)
		return
	}
	if rec.State == claimSettled {
		// A retry of a claim that already settled answers from the journal.
		var reason *string
		if rec.Reason != "" {
			reason = &rec.Reason
		}
		c.JSON(http.StatusOK, gin.H{"code": rec.Result, "reason": reason})
		return
	}
	// An existing row that is pending, unknown, or abandoned may have reached
	// Anthropic, as when a stop cut it off mid-send; only a row that failed
	// before sending, with no attempt counted, did not.
	sentBefore := rec.Attempts > 0 || (existing && rec.State != claimFailed)
	if sentBefore {
		rec.Attempts = max(rec.Attempts, 1)
	}
	// The journal owns the request ID's window: past it, Anthropic may take
	// a resend as a new claim and spend a second reset.
	if sentBefore && (rec.State == claimAbandoned || s.now().Sub(rec.CreatedAt) >= retryWindow) {
		writeError(c, http.StatusBadGateway, "unknown_outcome", "this claim is too old to resend safely; check the account's resets before redeeming again")
		return
	}
	org, err := s.organization(ctx, a)
	if err != nil {
		if sentBefore {
			// An earlier send may have spent; the row keeps saying so.
			writeError(c, http.StatusBadGateway, "unknown_outcome", "couldn't read the account's organization to resend the claim")
			return
		}
		rec.State, rec.UpdatedAt = claimFailed, s.now()
		rec.Detail = "Couldn't read the account's organization, so nothing was sent."
		if errUpdate := s.repo.updateClaim(ctx, rec); errUpdate != nil {
			log.WithError(errUpdate).Warn("taproot resets: record failed claim")
		}
		writeError(c, http.StatusBadGateway, "upstream_failed", "couldn't read the account's organization; nothing was sent")
		return
	}
	if rec.State != claimPending && rec.State != claimUnknown {
		// Mark it before sending, so a stop mid-send leaves a row the next
		// start resends rather than one that says nothing went out.
		rec.State, rec.UpdatedAt = claimPending, s.now()
		if errUpdate := s.repo.updateClaim(ctx, rec); errUpdate != nil {
			internalError(c, errUpdate)
			return
		}
	}
	ans, errClaim := s.client.claim(ctx, a, org, body.GrantID, body.RequestID)
	s.settle(ctx, a, &rec, ans, errClaim, false)
	switch rec.State {
	case claimSettled:
		var reason *string
		if ans.Reason != "" {
			reason = &ans.Reason
		}
		c.JSON(http.StatusOK, gin.H{"code": ans.Result, "reason": reason})
	case claimUnknown:
		writeError(c, http.StatusBadGateway, "unknown_outcome", "no answer settled the claim; retry with the same request ID")
	default:
		writeError(c, http.StatusBadGateway, "upstream_failed", "the claim was not sent; nothing was spent")
	}
}

// manualRecord finds the journal row for a dashboard retry, or writes a new
// one. It refuses while another claim on the account is unsettled.
func (s *Service) manualRecord(c *gin.Context, a *coreauth.Auth, authIndex, grantID, requestID string) (claimRecord, bool, error) {
	ctx := c.Request.Context()
	existing, err := s.repo.claimByRequestID(ctx, requestID)
	if err != nil {
		return claimRecord{}, false, err
	}
	if existing != nil {
		if existing.AuthIndex != authIndex || existing.GrantID != grantID || existing.Trigger != "manual" {
			writeError(c, http.StatusBadRequest, "invalid_body", "that request ID belongs to another claim")
			return claimRecord{}, false, errors.New("request ID reused")
		}
		return *existing, true, nil
	}
	unsettled, err := s.repo.unsettledClaims(ctx)
	if err != nil {
		return claimRecord{}, false, err
	}
	for _, u := range unsettled {
		if u.AuthIndex == authIndex {
			return claimRecord{}, false, errClaimInFlight
		}
	}
	now := s.now()
	account, grant := s.labels(authIndex, grantID)
	rec := claimRecord{RequestID: requestID, AuthIndex: authIndex, AccountLabel: account, GrantID: grantID, GrantLabel: grant,
		Trigger: "manual", State: claimPending, Refill: -1, Detail: "Redeemed from the dashboard.", CreatedAt: now, UpdatedAt: now}
	if rec.ID, err = s.repo.insertClaim(ctx, rec); err != nil {
		return claimRecord{}, false, err
	}
	return rec, false, nil
}
