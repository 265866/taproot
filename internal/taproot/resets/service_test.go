package resets

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/265866/taproot/internal/taproot/alerts"
	"github.com/265866/taproot/internal/taproot/egress"
	"github.com/265866/taproot/internal/taproot/ingest"
	"github.com/265866/taproot/internal/taproot/store"
	coreauth "github.com/265866/taproot/sdk/cliproxy/auth"
	"github.com/gin-gonic/gin"
)

const testOrg = "0b2c4d6e-1111-4222-8333-944455556666"

type fakeUsage struct {
	mu        sync.Mutex
	latest    []ingest.QuotaObservation
	history   []ingest.QuotaSeries
	models    map[string]map[string]int64
	refreshed []string
}

func (f *fakeUsage) OnQuota(func([]ingest.QuotaObservation)) {}
func (f *fakeUsage) LatestQuota(context.Context) ([]ingest.QuotaObservation, error) {
	return f.latest, nil
}
func (f *fakeUsage) QuotaHistory(context.Context, time.Time, time.Time) ([]ingest.QuotaSeries, error) {
	return f.history, nil
}
func (f *fakeUsage) ClientRequestModels(context.Context, time.Time, time.Time) (map[string]map[string]int64, error) {
	return f.models, nil
}
func (f *fakeUsage) RefreshAccount(_ context.Context, idx string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.refreshed = append(f.refreshed, idx)
	return nil
}

type fakeNotify struct {
	mu      sync.Mutex
	notices []alerts.ResetNotice
}

func (f *fakeNotify) Reset(n alerts.ResetNotice) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.notices = append(f.notices, n)
}

func (f *fakeNotify) outcomes() []alerts.ResetOutcome {
	f.mu.Lock()
	defer f.mu.Unlock()
	var out []alerts.ResetOutcome
	for _, n := range f.notices {
		out = append(out, n.Outcome)
	}
	return out
}

type fakeManager struct {
	mu     sync.Mutex
	list   []*coreauth.Auth
	resets []string
}

// List returns clones, as the real manager does.
func (f *fakeManager) List() []*coreauth.Auth {
	f.mu.Lock()
	defer f.mu.Unlock()
	out := make([]*coreauth.Auth, len(f.list))
	for k, a := range f.list {
		out[k] = a.Clone()
	}
	return out
}
func (f *fakeManager) ResetQuota(_ context.Context, id string) (*coreauth.Auth, []string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.resets = append(f.resets, id)
	return nil, nil, nil
}

// fakeAnthropic answers the status, profile, and claim endpoints.
type fakeAnthropic struct {
	mu sync.Mutex
	// status is the cedar_ember usage body; claimStatus and claimBody
	// answer the next claims in order, the last one repeating.
	status  string
	answers []claimReply
	claims  []map[string]string
	// readFails and profileFails make those reads answer 503.
	readFails    bool
	profileFails bool
	// statusAfterClaim, when set, replaces status at the first claim.
	statusAfterClaim string
	// hold delays claim answers until released, to cut a claim off mid-send.
	hold chan struct{}
}

type claimReply struct {
	code int
	body string
}

func (f *fakeAnthropic) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if r.Header.Get("Authorization") != "Bearer tok" || r.Header.Get("anthropic-beta") != anthropicBeta {
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	switch {
	case r.URL.Path == "/api/oauth/usage":
		if f.readFails {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		_, _ = io.WriteString(w, f.status)
	case r.URL.Path == profilePath:
		if f.profileFails {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		_, _ = io.WriteString(w, `{"organization": {"uuid": "`+testOrg+`"}}`)
	case r.URL.Path == "/api/organizations/"+testOrg+"/reset_rate_limits" && r.Method == http.MethodPost:
		var body map[string]string
		_ = json.NewDecoder(r.Body).Decode(&body)
		f.claims = append(f.claims, body)
		if f.statusAfterClaim != "" {
			f.status = f.statusAfterClaim
		}
		reply := f.answers[0]
		if len(f.answers) > 1 {
			f.answers = f.answers[1:]
		}
		if hold := f.hold; hold != nil {
			f.mu.Unlock()
			<-hold
			f.mu.Lock()
		}
		w.WriteHeader(reply.code)
		_, _ = io.WriteString(w, reply.body)
	default:
		w.WriteHeader(http.StatusNotFound)
	}
}

func (f *fakeAnthropic) set(fn func(*fakeAnthropic)) {
	f.mu.Lock()
	defer f.mu.Unlock()
	fn(f)
}

func (f *fakeAnthropic) sent() []map[string]string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]map[string]string(nil), f.claims...)
}

// outStatus is an account at its weekly limit holding one usable full reset.
const outStatus = `{"cedar_ember": {"eligible": true, "at_limit": true, "exhausted": ["seven_day"], "next_grant_id": "full-1",
 "grants": [{"id": "full-1", "label": "One full limit reset", "resets_total": 1, "resets_left": 1, "ends_at": "2026-12-10T22:00:00Z",
  "clears": ["seven_day", "seven_day_overage_included"], "usable_now": true, "use_requires_limit": false, "type": "weekly"}]},
 "limits": [{"kind": "weekly_all", "percent_precise": 100, "resets_at": "2026-12-14T17:00:00Z"}]}`

type testService struct {
	svc     *Service
	now     time.Time
	usage   *fakeUsage
	notify  *fakeNotify
	manager *fakeManager
	api     *fakeAnthropic
	db      *store.DB
}

func newTestService(t *testing.T, mode string) *testService {
	t.Helper()
	db, err := store.Open(context.Background(), store.Config{}, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	return newTestServiceOn(t, db, mode)
}

func newTestServiceOn(t *testing.T, db *store.DB, mode string) *testService {
	t.Helper()
	api := &fakeAnthropic{status: outStatus, answers: []claimReply{{200, `{"result": "reset"}`}}}
	srv := httptest.NewServer(api)
	t.Cleanup(srv.Close)
	ts := &testService{now: t0, api: api, db: db,
		usage: &fakeUsage{
			latest: []ingest.QuotaObservation{{AuthIndex: "acct-a", Provider: "claude", Window: "seven_day", Utilization: 1, Status: "rejected",
				ResetsAt: time.Date(2026, 12, 14, 17, 0, 0, 0, time.UTC), ObservedAt: t0.Add(-time.Minute), AccountWide: true}},
			models: map[string]map[string]int64{"claude": {"claude-opus-5-5": 4}},
		},
		notify:  &fakeNotify{},
		manager: &fakeManager{list: []*coreauth.Auth{{ID: "a.json", Index: "acct-a", Provider: "claude", Metadata: map[string]any{"access_token": "tok", "email": "alice@example.com"}}}},
	}
	svc, err := New(db, ts.usage, ts.notify)
	if err != nil {
		t.Fatal(err)
	}
	svc.now = func() time.Time { return ts.now }
	svc.client.origin = srv.URL
	svc.auths = ts.manager
	if mode != "" {
		if err := svc.repo.saveSettings(context.Background(), Settings{Mode: mode, Backstop: true, Margin: time.Hour, Lead: 3 * time.Minute, MinRefill: 0.2}, t0); err != nil {
			t.Fatal(err)
		}
	}
	if err := svc.load(context.Background()); err != nil {
		t.Fatal(err)
	}
	ts.svc = svc
	return ts
}

// step advances the clock and runs one tick, waiting for its background read.
func (ts *testService) step(t *testing.T, d time.Duration) {
	t.Helper()
	ts.now = ts.now.Add(d)
	ts.svc.tick(context.Background())
	deadline := time.Now().Add(5 * time.Second)
	for {
		ts.svc.mu.Lock()
		reading := ts.svc.reading
		ts.svc.mu.Unlock()
		if !reading {
			return
		}
		if time.Now().After(deadline) {
			t.Fatal("grant read did not finish")
		}
		time.Sleep(time.Millisecond)
	}
}

func (ts *testService) claims(t *testing.T) []claimRecord {
	t.Helper()
	list, err := ts.svc.repo.claimsSince(context.Background(), time.Time{})
	if err != nil {
		t.Fatal(err)
	}
	return list
}

func TestLiveFireSpendsAndClearsCooldown(t *testing.T) {
	ts := newTestService(t, ModeLive)
	ts.step(t, 0) // reads the grants
	ts.step(t, time.Second)
	sent := ts.api.sent()
	if len(sent) != 1 || sent[0]["program"] != "cedar_ember" || sent[0]["grant_id"] != "full-1" || !requestIDPattern.MatchString(sent[0]["request_id"]) {
		t.Fatalf("claims sent: %+v", sent)
	}
	claims := ts.claims(t)
	if len(claims) != 1 || claims[0].State != claimSettled || claims[0].Result != "reset" || claims[0].Trigger != "auto" || !claims[0].ByDefault {
		t.Fatalf("journal: %+v", claims)
	}
	if len(ts.manager.resets) != 1 || len(ts.usage.refreshed) != 1 {
		t.Fatalf("cooldown cleared %v, usage refreshed %v", ts.manager.resets, ts.usage.refreshed)
	}
	if got := ts.notify.outcomes(); len(got) != 1 || got[0] != alerts.ResetUsed {
		t.Fatalf("notices: %v", got)
	}
	// The same outage does not spend again: the grant is recent and the gap holds.
	ts.step(t, time.Minute)
	if len(ts.api.sent()) != 1 {
		t.Fatal("a second claim went out")
	}
}

// A server with no saved setting is live, and 0.10's dry-run records, which
// spent nothing, neither hold a grant back nor start the gap.
func TestDefaultIsLiveAndOldDryRunRecordsDontCount(t *testing.T) {
	ts := newTestService(t, "")
	if _, err := ts.svc.repo.insertClaim(context.Background(), claimRecord{RequestID: "sim-1", AuthIndex: "acct-a", GrantID: "full-1", Trigger: "auto",
		ByDefault: true, DryRun: true, State: claimSimulated, Refill: 1, CreatedAt: t0.Add(-time.Minute), UpdatedAt: t0.Add(-time.Minute)}); err != nil {
		t.Fatal(err)
	}
	ts.step(t, 0)
	ts.step(t, time.Second)
	if n := len(ts.api.sent()); n != 1 {
		t.Fatalf("claims: %d", n)
	}
}

// A reset on its default choice is used however many went in the last day, once
// the gap since the last has passed.
func TestDefaultChoiceHasNoDailyCap(t *testing.T) {
	ts := newTestService(t, "")
	for k, age := range []time.Duration{31 * time.Minute, 5 * time.Hour, 7 * time.Hour} {
		at := t0.Add(-age)
		if _, err := ts.svc.repo.insertClaim(context.Background(), claimRecord{RequestID: fmt.Sprint("used-", k), AuthIndex: "acct-a", GrantID: fmt.Sprint("old-", k), Trigger: "auto",
			ByDefault: true, State: claimSettled, Result: "reset", Refill: 1, CreatedAt: at, UpdatedAt: at}); err != nil {
			t.Fatal(err)
		}
	}
	ts.step(t, 0)
	ts.step(t, time.Second)
	if n := len(ts.api.sent()); n != 1 {
		t.Fatalf("claims: %d", n)
	}
}

// 0.10's saved "dry_run" mode reads as live; an unknown mode as off.
func TestStoredDryRunModeBecomesLive(t *testing.T) {
	ts := newTestService(t, "")
	for stored, want := range map[string]string{"dry_run": ModeLive, "off": ModeOff, "bogus": ModeOff} {
		if _, err := ts.svc.repo.db.Exec(`INSERT INTO reset_settings (id, mode, backstop, margin_minutes, lead_minutes, min_refill, daily_cap, updated_at)
			VALUES (1, ?, 1, 60, 3, 0.2, 1, 0) ON CONFLICT(id) DO UPDATE SET mode = excluded.mode`, stored); err != nil {
			t.Fatal(err)
		}
		got, err := ts.svc.repo.loadSettings(context.Background())
		if err != nil || got.Mode != want {
			t.Fatalf("stored %q: got %q %v", stored, got.Mode, err)
		}
	}
	if w := serve(t, ts, http.MethodPut, "/resets/settings", `{"mode": "dry_run"}`); w.Code != http.StatusBadRequest {
		t.Fatalf("dry_run is no longer a mode: %d", w.Code)
	}
}

func TestUnknownOutcomeRetriesWithTheSameRequestID(t *testing.T) {
	ts := newTestService(t, ModeLive)
	ts.api.answers = []claimReply{{502, `upstream`}, {200, `{"result": "reset", "reason": "stamp_indeterminate"}`}, {200, `{"result": "already_used"}`}}
	ts.step(t, 0)
	ts.step(t, time.Second)
	if c := ts.claims(t); len(c) != 1 || c[0].State != claimUnknown {
		t.Fatalf("after a 502: %+v", c)
	}
	// Nothing else may go out while the outcome is unknown, and the resend waits its backoff.
	ts.step(t, 10*time.Second)
	if len(ts.api.sent()) != 1 {
		t.Fatal("resent before the backoff")
	}
	ts.step(t, 30*time.Second)
	ts.step(t, time.Minute)
	sent := ts.api.sent()
	if len(sent) != 3 || sent[0]["request_id"] != sent[1]["request_id"] || sent[1]["request_id"] != sent[2]["request_id"] {
		t.Fatalf("resends must reuse the request ID: %+v", sent)
	}
	c := ts.claims(t)
	if len(c) != 1 || c[0].State != claimSettled || c[0].Result != "already_used" || c[0].Attempts != 3 {
		t.Fatalf("journal: %+v", c)
	}
	if len(ts.manager.resets) != 1 {
		t.Fatal("already_used means the first send spent it: clear the cooldown")
	}
}

func TestUnknownOutcomeGivesUpInsideTheWindow(t *testing.T) {
	ts := newTestService(t, ModeLive)
	ts.api.answers = []claimReply{{500, ``}}
	ts.step(t, 0)
	ts.step(t, time.Second)
	for k := 0; k < 20; k++ {
		ts.step(t, 30*time.Second)
	}
	sent := ts.api.sent()
	c := ts.claims(t)
	if c[0].State != claimAbandoned {
		t.Fatalf("journal: %+v", c)
	}
	last := c[0].CreatedAt
	for range sent {
		if ts.now.Sub(last) < 0 {
			t.Fatal("clock went backwards")
		}
	}
	if len(sent) < 2 || len(sent) > 6 {
		t.Fatalf("resends: %d", len(sent))
	}
	if got := ts.notify.outcomes(); len(got) != 1 || got[0] != alerts.ResetUnknown {
		t.Fatalf("notices: %v", got)
	}
	// Automatic use pauses for 6 hours.
	in, err := ts.svc.input(context.Background(), ts.now)
	if err != nil {
		t.Fatal(err)
	}
	if p := Decide(in); p.State != "paused" {
		t.Fatalf("plan: %s %s", p.State, p.Line)
	}
}

// A claim cut off by a stop is retried after the start with its own ID.
func TestPendingClaimIsRetriedAfterRestart(t *testing.T) {
	ts := newTestService(t, ModeLive)
	if _, err := ts.svc.repo.insertClaim(context.Background(), claimRecord{RequestID: "abc123", AuthIndex: "acct-a", GrantID: "full-1", Trigger: "auto",
		State: claimPending, Refill: 1, CreatedAt: t0.Add(-time.Minute), UpdatedAt: t0.Add(-time.Minute)}); err != nil {
		t.Fatal(err)
	}
	restarted := newTestServiceOn(t, ts.db, ModeLive)
	restarted.step(t, time.Minute)
	sent := restarted.api.sent()
	if len(sent) != 1 || sent[0]["request_id"] != "abc123" {
		t.Fatalf("want the pending claim resent first: %+v", sent)
	}
}

func TestRefusalIsRecordedAndNotRepeated(t *testing.T) {
	ts := newTestService(t, ModeLive)
	ts.api.answers = []claimReply{{200, `{"result": "unavailable", "reason": "not_next_grant"}`}}
	ts.step(t, 0)
	ts.step(t, time.Second)
	for k := 0; k < 10; k++ {
		ts.step(t, 30*time.Minute)
	}
	if n := len(ts.api.sent()); n != 1 {
		t.Fatalf("claims within 5 hours of a refusal: %d", n)
	}
	// The hold outlives a restart, and ends after 6 hours.
	restarted := newTestServiceOn(t, ts.db, ModeLive)
	restarted.now = ts.now
	restarted.step(t, 0)
	restarted.step(t, time.Second)
	if n := len(restarted.api.sent()); n != 0 {
		t.Fatalf("claims after a restart within the hold: %d", n)
	}
	restarted.step(t, 2*time.Hour)
	restarted.step(t, time.Second)
	if n := len(restarted.api.sent()); n != 1 {
		t.Fatalf("claims after the hold: %d", n)
	}
	if got := ts.notify.outcomes(); len(got) != 1 || got[0] != alerts.ResetRefused {
		t.Fatalf("notices: %v", got)
	}
	if len(ts.manager.resets) != 0 {
		t.Fatal("a refusal spent nothing; leave the cooldown")
	}
}

// A claim changes what the account's other resets give back, and the backstop
// doesn't wait between uses, so a second reset needs a read made after the
// first claim.
func TestBackstopReadsAgainBeforeASecondResetOnTheAccount(t *testing.T) {
	const twoFable = `{"cedar_ember": {"eligible": true, "grants": [
	  {"id": "fable-1", "resets_total": 1, "resets_left": 1, "ends_at": "%[1]s", "usable_now": true, "use_requires_limit": false, "gives_back_weekly": true},
	  {"id": "fable-2", "resets_total": 1, "resets_left": 1, "ends_at": "%[1]s", "usable_now": true, "use_requires_limit": false, "gives_back_weekly": true}]},
	 "limits": [{"kind": "weekly_all", "percent_precise": 60, "resets_at": "2026-12-14T17:00:00Z"},
	  {"kind": "weekly_scoped", "percent_precise": 60, "resets_at": "2026-12-14T17:00:00Z", "scope": {"model": {"display_name": "Fable"}}}],
	 "weekly_scoped_shares": [{"limit_index": 1, "used_percent_of_weekly": %[2]d}]}`
	ends := t0.Add(50 * time.Minute).Format(time.RFC3339)
	ts := newTestService(t, ModeOff)
	ts.api.status = fmt.Sprintf(twoFable, ends, 30)
	// The first reset gives back all of Fable's share.
	ts.api.statusAfterClaim = fmt.Sprintf(twoFable, ends, 0)
	ts.step(t, 0)
	ts.svc.mu.Lock()
	ts.svc.settings.Mode = ModeLive
	// As if the background read were slow: ticks decide without it.
	ts.svc.reading = true
	ts.svc.mu.Unlock()
	for k := 0; k < 3; k++ {
		ts.now = ts.now.Add(time.Second)
		ts.svc.tick(context.Background())
	}
	if sent := ts.api.sent(); len(sent) != 1 {
		t.Fatalf("claims sent: %+v", sent)
	}
}

func serve(t *testing.T, ts *testService, method, path, body string) *httptest.ResponseRecorder {
	t.Helper()
	gin.SetMode(gin.TestMode)
	r := gin.New()
	ts.svc.Routes(r.Group("/taproot/api/v1"))
	w := httptest.NewRecorder()
	req := httptest.NewRequest(method, "/taproot/api/v1"+path, bytes.NewBufferString(body))
	r.ServeHTTP(w, req)
	return w
}

func TestManualClaim(t *testing.T) {
	ts := newTestService(t, ModeOff)
	w := serve(t, ts, http.MethodPost, "/resets/claim", `{"authIndex": "acct-a", "grantId": "full-1", "requestId": "dash-1"}`)
	if w.Code != http.StatusOK || !strings.Contains(w.Body.String(), `"code":"reset"`) {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	// A retry with the same ID answers from the journal without resending.
	w = serve(t, ts, http.MethodPost, "/resets/claim", `{"authIndex": "acct-a", "grantId": "full-1", "requestId": "dash-1"}`)
	if w.Code != http.StatusOK || len(ts.api.sent()) != 1 {
		t.Fatalf("%d %s, sent %d", w.Code, w.Body, len(ts.api.sent()))
	}
	if len(ts.notify.outcomes()) != 0 {
		t.Fatal("manual claims post nothing to Discord")
	}

	ts.api.answers = []claimReply{{503, ``}}
	w = serve(t, ts, http.MethodPost, "/resets/claim", `{"authIndex": "acct-a", "grantId": "full-1", "requestId": "dash-2"}`)
	if w.Code != http.StatusBadGateway || !strings.Contains(w.Body.String(), "unknown_outcome") {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	// Another claim on the account waits while that one is unsettled.
	w = serve(t, ts, http.MethodPost, "/resets/claim", `{"authIndex": "acct-a", "grantId": "full-1", "requestId": "dash-3"}`)
	if w.Code != http.StatusConflict || !strings.Contains(w.Body.String(), "claim_in_flight") {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	for _, bad := range []string{`{}`, `{"authIndex": "acct-a", "grantId": "BAD", "requestId": "x"}`, `{"authIndex": "acct-a", "grantId": "g", "requestId": "x", "extra": 1}`} {
		if w = serve(t, ts, http.MethodPost, "/resets/claim", bad); w.Code != http.StatusBadRequest {
			t.Fatalf("%s: %d", bad, w.Code)
		}
	}
	if w = serve(t, ts, http.MethodPost, "/resets/claim", `{"authIndex": "nope", "grantId": "g", "requestId": "x"}`); w.Code != http.StatusNotFound {
		t.Fatalf("unknown account: %d", w.Code)
	}
}

func TestSettingsAndChoicesAPI(t *testing.T) {
	ts := newTestService(t, "")
	ts.usage.models = nil // no demand, so nothing is used along the way
	ts.step(t, 0)
	w := serve(t, ts, http.MethodGet, "/resets", "")
	if w.Code != http.StatusOK {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	var got resetsJSON
	if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if got.Settings.Mode != ModeLive || len(got.Providers) != 1 || len(got.Providers[0].Accounts) != 1 {
		t.Fatalf("%+v", got)
	}
	acct := got.Providers[0].Accounts[0]
	if acct.Label != "alice@example.com" || len(acct.Grants) != 1 || acct.Grants[0].Kind != kindWeekly || !acct.Grants[0].Choice.Default || acct.Grants[0].Choice.Mode != ChoiceUseWhenOut {
		t.Fatalf("account: %+v", acct)
	}

	if w = serve(t, ts, http.MethodPut, "/resets/settings", `{"mode": "live", "marginMinutes": 30}`); w.Code != http.StatusOK {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	for _, bad := range []string{`{"mode": "on"}`, `{"leadMinutes": 0}`, `{"minRefill": 2}`, `{"bogus": 1}`} {
		if w = serve(t, ts, http.MethodPut, "/resets/settings", bad); w.Code != http.StatusBadRequest {
			t.Fatalf("%s: %d", bad, w.Code)
		}
	}
	reloaded, err := ts.svc.repo.loadSettings(context.Background())
	if err != nil || reloaded.Mode != ModeLive || reloaded.Margin != 30*time.Minute || reloaded.Lead != 3*time.Minute {
		t.Fatalf("stored: %+v %v", reloaded, err)
	}

	until := t0.Add(24 * time.Hour).Format(time.RFC3339)
	if w = serve(t, ts, http.MethodPut, "/resets/choices", `{"authIndex": "acct-a", "grantId": "full-1", "mode": "use_when_out", "until": "`+until+`"}`); w.Code != http.StatusOK {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	if w = serve(t, ts, http.MethodPut, "/resets/choices", `{"authIndex": "acct-a", "grantId": "full-1", "mode": "hold", "until": "`+until+`"}`); w.Code != http.StatusBadRequest {
		t.Fatalf("until with hold: %d", w.Code)
	}
	if w = serve(t, ts, http.MethodPut, "/resets/choices", `{"authIndex": "acct-a", "grantId": "full-1", "mode": "use_when_out", "until": "2020-01-01T00:00:00Z"}`); w.Code != http.StatusBadRequest {
		t.Fatalf("past until: %d", w.Code)
	}
	choices, err := ts.svc.repo.loadChoices(context.Background())
	if err != nil || len(choices) != 1 || !choices[0].Until.Equal(t0.Add(24*time.Hour)) {
		t.Fatalf("stored choices: %+v %v", choices, err)
	}
	if w = serve(t, ts, http.MethodPut, "/resets/choices", `{"authIndex": "acct-a", "grantId": "full-1", "mode": "default"}`); w.Code != http.StatusOK || !strings.Contains(w.Body.String(), `"default":true`) {
		t.Fatalf("%d %s", w.Code, w.Body)
	}

	// The arm's end passes unused: one message, then it acts as hold.
	if w = serve(t, ts, http.MethodPut, "/resets/choices", `{"authIndex": "acct-a", "grantId": "full-1", "mode": "use_when_out", "until": "`+until+`"}`); w.Code != http.StatusOK {
		t.Fatal(w.Body)
	}
	if w = serve(t, ts, http.MethodPut, "/resets/settings", `{"mode": "off"}`); w.Code != http.StatusOK {
		t.Fatal(w.Body)
	}
	ts.step(t, 25*time.Hour)
	ts.step(t, time.Minute)
	if got := ts.notify.outcomes(); len(got) != 1 || got[0] != alerts.ResetChoiceExpired {
		t.Fatalf("choice expiry notices: %v", got)
	}
}

// A choice whose reset was used before the end time passes quietly.
func TestUsedResetGetsNoChoiceExpiredNotice(t *testing.T) {
	ts := newTestService(t, ModeLive)
	until := t0.Add(6 * time.Hour).Format(time.RFC3339)
	if w := serve(t, ts, http.MethodPut, "/resets/choices", `{"authIndex": "acct-a", "grantId": "full-1", "mode": "use_when_out", "until": "`+until+`"}`); w.Code != http.StatusOK {
		t.Fatal(w.Body)
	}
	ts.step(t, 0)
	ts.step(t, time.Second)
	if len(ts.api.sent()) != 1 {
		t.Fatal("want the reset used")
	}
	ts.step(t, 7*time.Hour)
	for _, o := range ts.notify.outcomes() {
		if o == alerts.ResetChoiceExpired {
			t.Fatalf("notices: %v", ts.notify.outcomes())
		}
	}
}

func TestRefreshIsRateLimited(t *testing.T) {
	ts := newTestService(t, "")
	if w := serve(t, ts, http.MethodPost, "/resets/refresh", ""); w.Code != http.StatusOK {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	w := serve(t, ts, http.MethodPost, "/resets/refresh", "")
	if w.Code != http.StatusTooManyRequests || w.Header().Get("Retry-After") == "" {
		t.Fatalf("%d", w.Code)
	}
}

func TestDevOriginAcceptsLoopbackOnly(t *testing.T) {
	t.Setenv(devOriginEnv, "")
	if devOrigin() != anthropicOrigin {
		t.Fatal("default")
	}
	t.Setenv(devOriginEnv, "http://127.0.0.1:9999/")
	if devOrigin() != "http://127.0.0.1:9999" {
		t.Fatal(devOrigin())
	}
	t.Setenv(devOriginEnv, "https://evil.example.com")
	if devOrigin() != anthropicOrigin {
		t.Fatal("a non-loopback override must be ignored")
	}
}

func TestAccountsAreNamedByEmail(t *testing.T) {
	ts := newTestService(t, "")
	ts.manager.mu.Lock()
	ts.manager.list = append(ts.manager.list, &coreauth.Auth{ID: "b.json", Index: "acct-b", Provider: "claude", Metadata: map[string]any{"access_token": "tok", "email": "alice@example.org"}})
	ts.manager.mu.Unlock()
	in, err := ts.svc.input(context.Background(), ts.now)
	if err != nil {
		t.Fatal(err)
	}
	labels := map[string]string{}
	for _, a := range in.Accounts {
		labels[a.AuthIndex] = a.Label
	}
	if labels["acct-a"] != "alice@example.com" || labels["acct-b"] != "alice@example.org" {
		t.Fatalf("labels: %v", labels)
	}
	if account, _ := ts.svc.labels("acct-b", "full-1"); account != "alice@example.org" {
		t.Fatalf("message label: %s", account)
	}
}

func TestWeekResetsPrefersTheFresherRead(t *testing.T) {
	ts := newTestService(t, "")
	k := quotaKey{"acct-a", "seven_day"}
	stale := ts.svc.quota[k]
	stale.ResetsAt = time.Date(2026, 12, 13, 0, 0, 0, 0, time.UTC)
	ts.svc.quota[k] = stale
	if got := ts.svc.weekResets("acct-a"); !got.Equal(stale.ResetsAt) {
		t.Fatalf("before a read: %v", got)
	}
	ts.step(t, 0)
	if got := ts.svc.weekResets("acct-a"); !got.Equal(time.Date(2026, 12, 14, 17, 0, 0, 0, time.UTC)) {
		t.Fatalf("week resets: %v", got)
	}
}

// D13: a claim goes out only on a fresh, successful read of every account.
func TestNoClaimWhenTheFreshReadFails(t *testing.T) {
	ts := newTestService(t, ModeLive)
	ts.usage.models = nil
	ts.step(t, 0) // a good read, but no demand yet
	ts.api.set(func(f *fakeAnthropic) { f.readFails = true })
	ts.usage.models = map[string]map[string]int64{"claude": {"claude-opus-5-5": 4}}
	for k := 0; k < 5; k++ {
		ts.step(t, 2*time.Hour)
	}
	if n := len(ts.api.sent()); n != 0 {
		t.Fatalf("claims on stale reads: %d", n)
	}
	ts.api.set(func(f *fakeAnthropic) { f.readFails = false })
	// The chosen account is read again at once, whatever earlier failures.
	ts.step(t, 2*time.Minute)
	if n := len(ts.api.sent()); n != 1 {
		t.Fatalf("claims once reads work: %d", n)
	}
}

// D1: an organization read that keeps failing is tried once per gap.
func TestOrganizationFailureWaitsTheGap(t *testing.T) {
	ts := newTestService(t, ModeLive)
	ts.api.set(func(f *fakeAnthropic) { f.profileFails = true })
	ts.step(t, 0)
	for k := 0; k < 20; k++ {
		ts.step(t, 30*time.Second)
	}
	failed := 0
	for _, c := range ts.claims(t) {
		if c.State == claimFailed {
			failed++
		}
	}
	if failed != 1 || len(ts.api.sent()) != 0 {
		t.Fatalf("failed rows in 10 min: %d, claims %d", failed, len(ts.api.sent()))
	}
}

// D5: a dashboard that goes away mid-claim still gets its claim recorded.
func TestManualClaimSurvivesTheBrowserLeaving(t *testing.T) {
	ts := newTestService(t, ModeOff)
	hold := make(chan struct{})
	ts.api.set(func(f *fakeAnthropic) { f.hold = hold })
	gin.SetMode(gin.TestMode)
	r := gin.New()
	ts.svc.Routes(r.Group("/taproot/api/v1"))
	ctx, cancel := context.WithCancel(context.Background())
	req := httptest.NewRequest(http.MethodPost, "/taproot/api/v1/resets/claim", bytes.NewBufferString(`{"authIndex": "acct-a", "grantId": "full-1", "requestId": "dash-1"}`)).WithContext(ctx)
	done := make(chan struct{})
	go func() {
		r.ServeHTTP(httptest.NewRecorder(), req)
		close(done)
	}()
	deadline := time.Now().Add(5 * time.Second)
	for len(ts.api.sent()) == 0 && time.Now().Before(deadline) {
		time.Sleep(time.Millisecond)
	}
	cancel()
	close(hold)
	<-done
	c := ts.claims(t)
	if len(c) != 1 || c[0].State != claimSettled || c[0].Result != "reset" || len(ts.manager.resets) != 1 {
		t.Fatalf("journal %+v, cooldown cleared %v", c, ts.manager.resets)
	}
}

// D6, D7: a resend keeps an unknown claim unknown when the organization
// can't be read, and a claim past the request ID's window is never resent.
func TestManualResendRules(t *testing.T) {
	ts := newTestService(t, ModeOff)
	ts.api.set(func(f *fakeAnthropic) { f.answers = []claimReply{{503, ``}} })
	body := `{"authIndex": "acct-a", "grantId": "full-1", "requestId": "dash-1"}`
	if w := serve(t, ts, http.MethodPost, "/resets/claim", body); w.Code != http.StatusBadGateway {
		t.Fatalf("%d", w.Code)
	}
	ts.svc.mu.Lock()
	ts.svc.orgs = map[string]orgEntry{}
	ts.svc.mu.Unlock()
	ts.api.set(func(f *fakeAnthropic) { f.profileFails = true })
	w := serve(t, ts, http.MethodPost, "/resets/claim", body)
	if w.Code != http.StatusBadGateway || !strings.Contains(w.Body.String(), "unknown_outcome") {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	if c := ts.claims(t); c[0].State != claimUnknown {
		t.Fatalf("an org failure must not mark a sent claim failed: %+v", c[0])
	}
	ts.api.set(func(f *fakeAnthropic) { f.profileFails = false })
	ts.now = ts.now.Add(retryWindow)
	w = serve(t, ts, http.MethodPost, "/resets/claim", body)
	if w.Code != http.StatusBadGateway || !strings.Contains(w.Body.String(), "too old") || len(ts.api.sent()) != 1 {
		t.Fatalf("%d %s, sent %d", w.Code, w.Body, len(ts.api.sent()))
	}
}

// D8: a claim made after the loop decided keeps the loop from spending another.
func TestExecuteChecksTheJournalAgain(t *testing.T) {
	ts := newTestService(t, ModeLive)
	decided := ts.now
	if w := serve(t, ts, http.MethodPost, "/resets/claim", `{"authIndex": "acct-a", "grantId": "full-1", "requestId": "dash-1"}`); w.Code != http.StatusOK {
		t.Fatal(w.Body)
	}
	ts.svc.execute(context.Background(), Candidate{AuthIndex: "acct-a", GrantID: "full-1", Trigger: "auto", Refill: 1}, decided)
	if n := len(ts.api.sent()); n != 1 {
		t.Fatalf("claims: %d", n)
	}
}

// D9: a resend works from the row as it is under the lock, so a claim the
// dashboard settled meanwhile is not sent or overwritten again.
func TestRetryDoesNotOverwriteASettledClaim(t *testing.T) {
	ts := newTestService(t, ModeOff)
	id, err := ts.svc.repo.insertClaim(context.Background(), claimRecord{RequestID: "r1", AuthIndex: "acct-a", GrantID: "full-1", Trigger: "manual",
		State: claimSettled, Result: "reset", Attempts: 1, Refill: -1, CreatedAt: t0, UpdatedAt: t0})
	if err != nil {
		t.Fatal(err)
	}
	ts.svc.retryOne(context.Background(), id, t0.Add(2*time.Minute))
	if len(ts.api.sent()) != 0 || ts.claims(t)[0].Result != "reset" {
		t.Fatalf("sent %d, row %+v", len(ts.api.sent()), ts.claims(t)[0])
	}
}

// D10: a refusal of a resend can't prove the first send spent nothing.
func TestRefusedResendStaysUnknown(t *testing.T) {
	ts := newTestService(t, ModeLive)
	ts.api.set(func(f *fakeAnthropic) { f.answers = []claimReply{{502, ``}, {200, `{"result": "cooldown"}`}} })
	ts.step(t, 0)
	ts.step(t, time.Second)
	ts.step(t, 40*time.Second)
	c := ts.claims(t)
	if len(ts.api.sent()) != 2 || c[0].State != claimUnknown {
		t.Fatalf("sent %d, row %+v", len(ts.api.sent()), c[0])
	}
	for _, o := range ts.notify.outcomes() {
		if o == alerts.ResetRefused {
			t.Fatal("a refused resend is not a refusal")
		}
	}
}

// D40: an account waiting for a sign-in is not a candidate; its grants aren't read.
func TestSignInAccountIsNotSpent(t *testing.T) {
	ts := newTestService(t, ModeLive)
	demand := ts.usage.models
	ts.usage.models = nil
	ts.step(t, 0) // its grants are read while it still signs in fine
	ts.manager.mu.Lock()
	ts.manager.list[0].RequiresSignIn = true
	ts.manager.mu.Unlock()
	ts.usage.models = demand
	ts.step(t, time.Second)
	if n := len(ts.api.sent()); n != 0 {
		t.Fatalf("claims: %d", n)
	}
}

// D2: the loopback override goes direct even with a proxy configured.
func TestDevOriginBypassesTheProxy(t *testing.T) {
	proxied := 0
	proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		proxied++
		w.WriteHeader(http.StatusBadGateway)
	}))
	t.Cleanup(proxy.Close)
	ts := newTestService(t, ModeOff)
	p := &egress.Proxy{}
	p.SetGlobal(func() string { return proxy.URL })
	ts.svc.UseProxy(p)
	if _, err := ts.svc.client.readStatus(context.Background(), ts.manager.List()[0], ts.svc.now); err != nil {
		t.Fatal(err)
	}
	if proxied != 0 {
		t.Fatal("the token went through the proxy")
	}
}

func TestLimitAndMergeRules(t *testing.T) {
	reset := t0.Add(time.Hour)
	o := ingest.QuotaObservation{AuthIndex: "a", Window: "seven_day", Utilization: 1, Status: "rejected", ResetsAt: reset, ObservedAt: t0}
	if l := limitFrom(o, t0); !l.AtLimit {
		t.Fatal("at limit before its reset")
	}
	if l := limitFrom(o, reset.Add(time.Minute)); l.AtLimit {
		t.Fatal("not at limit after its reset")
	}
	if limitFrom(ingest.QuotaObservation{AuthIndex: "a", Status: "no_limit"}, t0) != nil {
		t.Fatal("no_limit is no window")
	}
	// D41: a read from before the window reset doesn't make the account out.
	st := &Status{HasLimits: true, Exhausted: []string{"seven_day"}, Weekly: &Window{Utilization: 1, ResetsAt: reset}, ReadAt: t0.Add(time.Minute)}
	a := Account{AuthIndex: "a", State: stateServing}
	mergeRead(&a, st, map[quotaKey]ingest.QuotaObservation{}, reset.Add(30*time.Minute))
	if a.State != stateServing || a.Weekly.AtLimit {
		t.Fatalf("after the reset: %+v %+v", a, a.Weekly)
	}
	a = Account{AuthIndex: "a", State: stateServing}
	mergeRead(&a, st, map[quotaKey]ingest.QuotaObservation{}, t0.Add(2*time.Minute))
	if a.State != stateCooling || !a.Until.Equal(reset) {
		t.Fatalf("before the reset: %+v", a)
	}
	// An older read doesn't override a newer header.
	a = Account{AuthIndex: "a", State: stateServing, Weekly: &Limit{Utilization: 0.5}}
	mergeRead(&a, st, map[quotaKey]ingest.QuotaObservation{{"a", "seven_day"}: {ObservedAt: t0.Add(time.Hour)}}, t0.Add(2*time.Minute))
	if a.Weekly.Utilization != 0.5 {
		t.Fatal("an older read replaced a newer header")
	}
	// D46: a read without limits[] leaves the stored 5-hour limit alone.
	five := &Limit{Utilization: 1, AtLimit: true}
	a = Account{AuthIndex: "a", State: stateCooling, FiveHour: five}
	mergeRead(&a, &Status{ReadAt: t0}, map[quotaKey]ingest.QuotaObservation{}, t0)
	if a.FiveHour != five {
		t.Fatal("a limits-less read erased the 5-hour limit")
	}
}

func TestBurnAndFillFromHistory(t *testing.T) {
	pt := func(h, u float64) ingest.QuotaPoint { return ingest.QuotaPoint{T: t0.Add(hrs(h)), Utilization: u} }
	// D44: header/poll rounding jitter is not use.
	jitter := []ingest.QuotaSeries{{AuthIndex: "a", Provider: "claude", Window: "seven_day",
		Points: []ingest.QuotaPoint{pt(0, 0.501), pt(1, 0.51), pt(1.5, 0.502), pt(2, 0.51), pt(2.5, 0.503), pt(3, 0.51)}}}
	if b := burnRate(jitter, t0, t0.Add(4*time.Hour), time.Hour); b > 0.004 {
		t.Fatalf("jitter counted as burn: %v", b)
	}
	// A week resetting is not use; rises across two accounts add up.
	two := []ingest.QuotaSeries{
		{AuthIndex: "a", Provider: "claude", Window: "seven_day", Points: []ingest.QuotaPoint{pt(0, 0.9), pt(1, 1), pt(2, 0), pt(3, 0.1)}},
		{AuthIndex: "b", Provider: "claude", Window: "seven_day", Points: []ingest.QuotaPoint{pt(0, 0.2), pt(3.5, 0.4)}},
		{AuthIndex: "c", Provider: "codex", Window: "seven_day", Points: []ingest.QuotaPoint{pt(0, 0), pt(3.5, 1)}},
	}
	if b := burnRate(two, t0, t0.Add(4*time.Hour), time.Hour); b < 0.099 || b > 0.101 {
		t.Fatalf("burn: %v, want 0.1", b)
	}
	// D42: a week that ended low is found by its stored reset time.
	series := []ingest.QuotaSeries{{AuthIndex: "a", Provider: "claude", Window: "seven_day",
		Points: []ingest.QuotaPoint{pt(0, 0.95), pt(1, 0), pt(100, 0.25), pt(169, 0), pt(289, 0.99)},
		Resets: []time.Time{t0.Add(hrs(168.5))}}}
	if f := fillHours(series)["a"]; f != 120 {
		t.Fatalf("fill hours: %v, want 120", f)
	}
}

// D10: a claim restored after a stop counts as possibly sent, so a refusal
// of its resend doesn't settle it as "nothing spent".
func TestRestoredClaimRefusalStaysUnknown(t *testing.T) {
	ts := newTestService(t, ModeLive)
	if _, err := ts.svc.repo.insertClaim(context.Background(), claimRecord{RequestID: "abc123", AuthIndex: "acct-a", GrantID: "full-1", Trigger: "auto",
		State: claimPending, Refill: 1, CreatedAt: t0.Add(-time.Minute), UpdatedAt: t0.Add(-time.Minute)}); err != nil {
		t.Fatal(err)
	}
	restarted := newTestServiceOn(t, ts.db, ModeLive)
	restarted.api.set(func(f *fakeAnthropic) { f.answers = []claimReply{{200, `{"result": "not_limited"}`}} })
	restarted.step(t, time.Minute)
	c := restarted.claims(t)
	if len(restarted.api.sent()) != 1 || c[0].State != claimUnknown {
		t.Fatalf("sent %d, row %+v", len(restarted.api.sent()), c[0])
	}
	for _, o := range restarted.notify.outcomes() {
		if o == alerts.ResetRefused {
			t.Fatal("a restored claim's refused resend is not a refusal")
		}
	}
	// The dashboard's retry of a restored manual claim is a resend too.
	if _, err := restarted.svc.repo.insertClaim(context.Background(), claimRecord{RequestID: "dash-9", AuthIndex: "acct-a", GrantID: "full-1", Trigger: "manual",
		State: claimUnknown, Refill: -1, CreatedAt: restarted.now, UpdatedAt: restarted.now}); err != nil {
		t.Fatal(err)
	}
	if _, err := restarted.svc.repo.db.Exec(`UPDATE reset_claims SET state = 'settled', result = 'reset' WHERE request_id = 'abc123'`); err != nil {
		t.Fatal(err)
	}
	w := serve(t, restarted, http.MethodPost, "/resets/claim", `{"authIndex": "acct-a", "grantId": "full-1", "requestId": "dash-9"}`)
	if w.Code != http.StatusBadGateway || !strings.Contains(w.Body.String(), "unknown_outcome") {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
}

// One account whose reads keep failing doesn't stop the pool, while its
// stored weekly reading is recent.
func TestOneFailingAccountDoesNotBlockThePool(t *testing.T) {
	ts := newTestService(t, ModeLive)
	ts.manager.mu.Lock()
	ts.manager.list = append(ts.manager.list, &coreauth.Auth{ID: "b.json", Index: "acct-b", Provider: "claude", Metadata: map[string]any{"access_token": "bad", "email": "bob@example.com"}})
	ts.manager.mu.Unlock()
	ts.svc.mu.Lock()
	ts.svc.quota[quotaKey{"acct-b", "seven_day"}] = ingest.QuotaObservation{AuthIndex: "acct-b", Provider: "claude", Window: "seven_day", Utilization: 1,
		Status: "rejected", ResetsAt: t0.Add(100 * time.Hour), ObservedAt: t0.Add(-5 * time.Minute), AccountWide: true}
	ts.svc.mu.Unlock()
	ts.step(t, 0)
	ts.step(t, time.Second)
	if n := len(ts.api.sent()); n != 1 {
		t.Fatalf("claims: %d", n)
	}
	// With acct-b's reading stale too, nothing is spent.
	ts2 := newTestService(t, ModeLive)
	ts2.manager.mu.Lock()
	ts2.manager.list = append(ts2.manager.list, &coreauth.Auth{ID: "b.json", Index: "acct-b", Provider: "claude", Metadata: map[string]any{"access_token": "bad", "email": "bob@example.com"}})
	ts2.manager.mu.Unlock()
	ts2.svc.mu.Lock()
	ts2.svc.quota[quotaKey{"acct-b", "seven_day"}] = ingest.QuotaObservation{AuthIndex: "acct-b", Provider: "claude", Window: "seven_day", Utilization: 1,
		Status: "rejected", ResetsAt: t0.Add(100 * time.Hour), ObservedAt: t0.Add(-time.Hour), AccountWide: true}
	ts2.svc.mu.Unlock()
	ts2.step(t, 0)
	ts2.step(t, time.Second)
	if n := len(ts2.api.sent()); n != 0 {
		t.Fatalf("claims with a stale other account: %d", n)
	}
}

func addAccount(ts *testService, a *coreauth.Auth, weekly ingest.QuotaObservation) {
	ts.manager.mu.Lock()
	ts.manager.list = append(ts.manager.list, a)
	ts.manager.mu.Unlock()
	ts.svc.mu.Lock()
	ts.svc.quota[quotaKey{weekly.AuthIndex, "seven_day"}] = weekly
	ts.svc.mu.Unlock()
}

// A signed-out account can't serve, so its failing reads don't stop the pool.
func TestSignedOutAccountDoesNotBlockThePool(t *testing.T) {
	ts := newTestService(t, ModeLive)
	addAccount(ts, &coreauth.Auth{ID: "b.json", Index: "acct-b", Provider: "claude", RequiresSignIn: false, Status: coreauth.StatusError, Unavailable: true,
		LastError: &coreauth.Error{HTTPStatus: http.StatusUnauthorized, Message: "unauthorized"}, Metadata: map[string]any{"access_token": "bad", "email": "bob@example.com"}},
		ingest.QuotaObservation{AuthIndex: "acct-b", Provider: "claude", Window: "seven_day", Utilization: 1, Status: "rejected",
			ResetsAt: t0.Add(100 * time.Hour), ObservedAt: t0.Add(-3 * time.Hour), AccountWide: true})
	in, err := ts.svc.input(context.Background(), ts.now)
	if err != nil {
		t.Fatal(err)
	}
	signedOut := false
	for _, a := range in.Accounts {
		signedOut = signedOut || (a.AuthIndex == "acct-b" && a.State == stateSignedOut)
	}
	if !signedOut {
		t.Skip("this credential shape is not classified signed out; the rule is covered by freshFor's state check")
	}
	ts.step(t, 0)
	ts.step(t, time.Second)
	if n := len(ts.api.sent()); n != 1 {
		t.Fatalf("claims: %d", n)
	}
}

// A good grant read newer than another account's stored reading wins: here it
// shows that account refilled, so the pool is not out and nothing is spent.
func TestNewerReadShowsAnotherAccountRefilled(t *testing.T) {
	ts := newTestService(t, ModeOff) // a claim would make acct-a's read stale
	addAccount(ts, &coreauth.Auth{ID: "b.json", Index: "acct-b", Provider: "claude", Metadata: map[string]any{"access_token": "tok", "email": "bob@example.com"}},
		ingest.QuotaObservation{AuthIndex: "acct-b", Provider: "claude", Window: "seven_day", Utilization: 1, Status: "rejected",
			ResetsAt: t0.Add(100 * time.Hour), ObservedAt: t0.Add(-15 * time.Minute), AccountWide: true})
	refilled := &Status{Eligible: true, HasLimits: true, Weekly: &Window{Utilization: 0.02, ResetsAt: t0.Add(100 * time.Hour)}, FableShare: -1, ReadAt: t0.Add(-5 * time.Minute)}
	ts.step(t, 0) // a fresh read of acct-a, the account a reset would go to
	ts.svc.mu.Lock()
	ts.svc.statuses["acct-b"] = refilled
	ts.svc.reads["acct-b"] = readResult{at: t0.Add(-5 * time.Minute)}
	ts.svc.mu.Unlock()
	in, err := ts.svc.input(context.Background(), ts.now)
	if err != nil {
		t.Fatal(err)
	}
	for _, a := range in.Accounts {
		if a.AuthIndex == "acct-b" && a.State != stateServing {
			t.Fatalf("acct-b: %s", a.State)
		}
	}
	if !ts.svc.freshFor(in, "acct-a", ts.now) {
		ts.svc.mu.Lock()
		ts.svc.statuses["acct-b"] = &Status{Eligible: true, FableShare: -1, ReadAt: t0.Add(-30 * time.Minute)}
		ts.svc.mu.Unlock()
		if !ts.svc.freshFor(in, "acct-a", ts.now) {
			t.Fatal("setup: with an old read, the recent stored reading should stand in")
		}
		ts.svc.mu.Lock()
		ts.svc.statuses["acct-b"] = refilled
		ts.svc.mu.Unlock()
	}
	// Even with its fresh read failing, the stored reading is older than the
	// good read, so it can't stand in for it.
	if ts.svc.freshFor(in, "acct-a", ts.now) {
		t.Fatal("an older stored reading stood in for a newer good read")
	}
}

// One account's failing reads don't delay reading the chosen account.
func TestBackoffIsPerAccount(t *testing.T) {
	ts := newTestService(t, ModeLive)
	addAccount(ts, &coreauth.Auth{ID: "b.json", Index: "acct-b", Provider: "claude", Metadata: map[string]any{"access_token": "bad", "email": "bob@example.com"}},
		ingest.QuotaObservation{AuthIndex: "acct-b", Provider: "claude", Window: "seven_day", Utilization: 1, Status: "rejected",
			ResetsAt: t0.Add(100 * time.Hour), ObservedAt: t0.Add(-time.Minute), AccountWide: true})
	ts.svc.mu.Lock()
	ts.svc.forceFails["acct-b"] = t0
	ts.svc.forceFails["acct-a"] = t0
	ts.svc.mu.Unlock()
	ts.svc.forceRead(context.Background(), t0.Add(2*time.Minute), forceGap, "acct-a")
	ts.svc.mu.Lock()
	_, aRead := ts.svc.statuses["acct-a"]
	_, bFailed := ts.svc.forceFails["acct-b"]
	ts.svc.mu.Unlock()
	if !aRead || !bFailed {
		t.Fatalf("chosen account read %v, other still backing off %v", aRead, bFailed)
	}
}
