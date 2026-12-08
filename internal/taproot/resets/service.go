// Package resets spends Claude reset grants on the user's behalf. Each reset
// is held or used when every Claude account is out; an expiry backstop uses a
// reset that would otherwise expire unused. The policy is Decide in engine.go;
// this file reads grants, keeps the claim journal, and sends claims.
package resets

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"math"
	"net/url"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/265866/taproot/internal/taproot/alerts"
	"github.com/265866/taproot/internal/taproot/egress"
	"github.com/265866/taproot/internal/taproot/ingest"
	"github.com/265866/taproot/internal/taproot/status"
	"github.com/265866/taproot/internal/taproot/store"
	coreauth "github.com/265866/taproot/sdk/cliproxy/auth"
	log "github.com/sirupsen/logrus"
)

const (
	tickInterval = 30 * time.Second
	// readInterval spaces the grant reads of an account; hotReadInterval is
	// used while the account is near or at its limit, or a grant expires soon.
	readInterval    = 3 * time.Hour
	hotReadInterval = 20 * time.Minute
	hotUtilization  = 0.85
	// freshBeforeFire is how recent every account's grant read must be when a
	// claim is sent; forceGap spaces the reads that freshen them, and
	// blockedReadGap the reads asked for while every reset looks blocked.
	freshBeforeFire = 2 * time.Minute
	forceGap        = time.Minute
	blockedReadGap  = 5 * time.Minute
	// quotaFresh is how recent another account's stored weekly reading must
	// be to stand in for a failed grant read: the idle poller reads every
	// 15 minutes by default.
	quotaFresh = 20 * time.Minute
	// retryWindow keeps every resend of a claim within the time Anthropic
	// honors its request ID; the dashboard uses 10 minutes.
	retryWindow = 9 * time.Minute
	// pauseAfterUnknown stops automatic use after a claim's outcome stayed
	// unknown; holdAfterRefusal keeps a reset Anthropic refused from being
	// tried again soon.
	pauseAfterUnknown = 6 * time.Hour
	holdAfterRefusal  = 6 * time.Hour
	demandWindow      = 10 * time.Minute
	burnWindow        = 72 * time.Hour
	recentBurnWindow  = 20 * time.Minute
	fillHistory       = 16 * 24 * time.Hour
	historyCacheTTL   = 10 * time.Minute
	orgCacheTTL       = 24 * time.Hour
	manualRefreshGap  = 30 * time.Second
	historyLimit      = 50
	// weekDrop is the fall in weekly use that marks a new week or a spent reset.
	weekDrop = 0.3
)

// retryBackoff is how long after an attempt the next resend of an unknown
// claim goes out: 30 s, 1 min, 2 min, 4 min, which ends inside retryWindow.
func retryBackoff(attempts int) time.Duration {
	d := 30 * time.Second
	for k := 1; k < attempts && k < 4; k++ {
		d *= 2
	}
	return d
}

// Usage is what the resets module reads from ingest.
type Usage interface {
	OnQuota(func([]ingest.QuotaObservation))
	LatestQuota(ctx context.Context) ([]ingest.QuotaObservation, error)
	QuotaHistory(ctx context.Context, from, to time.Time) ([]ingest.QuotaSeries, error)
	ClientRequestModels(ctx context.Context, from, to time.Time) (map[string]map[string]int64, error)
	RefreshAccount(ctx context.Context, authIndex string) error
}

// Notifier posts reset events to Discord.
type Notifier interface {
	Reset(alerts.ResetNotice)
}

type authManager interface {
	List() []*coreauth.Auth
	ResetQuota(ctx context.Context, authID string) (*coreauth.Auth, []string, error)
}

type readResult struct {
	at  time.Time
	err string
}

type orgEntry struct {
	uuid string
	at   time.Time
}

type quotaKey struct{ authIndex, window string }

type historyCache struct {
	at   time.Time
	burn float64
	fill map[string]float64
}

// Service is the resets module.
type Service struct {
	repo   repo
	usage  Usage
	notify Notifier
	client client
	now    func() time.Time
	wake   chan struct{}

	authMu sync.RWMutex
	auths  authManager

	mu       sync.Mutex
	loaded   bool
	settings Settings
	choices  map[string]storedChoice
	statuses map[string]*Status
	reads    map[string]readResult
	reading  bool
	quota    map[quotaKey]ingest.QuotaObservation
	history  historyCache
	orgs     map[string]orgEntry
	forcedAt time.Time
	// forceFails holds when each account's last forced read failed.
	forceFails map[string]time.Time
	refreshAt  time.Time

	// fireMu sends one claim at a time, automatic and manual alike.
	fireMu sync.Mutex
	// settingsMu serializes settings saves.
	settingsMu sync.Mutex
}

// New prepares the module. Start runs it.
func New(db *store.DB, usage Usage, notify Notifier) (*Service, error) {
	if db == nil || usage == nil || notify == nil {
		return nil, errors.New("resets need the store, ingest, and alerts")
	}
	s := &Service{
		repo:     repo{db: db.DB},
		usage:    usage,
		notify:   notify,
		client:   client{origin: devOrigin()},
		now:      time.Now,
		wake:     make(chan struct{}, 1),
		settings: DefaultSettings(),
		choices:  map[string]storedChoice{},
		statuses: map[string]*Status{},
		reads:    map[string]readResult{},
		quota:    map[quotaKey]ingest.QuotaObservation{},
		orgs:     map[string]orgEntry{},

		forceFails: map[string]time.Time{},
	}
	usage.OnQuota(s.observe)
	return s, nil
}

// devOriginEnv replaces api.anthropic.com for the resets module, so a local
// server can exercise reads and claims against a fake. Only a loopback URL is
// accepted, which keeps a stray variable from sending tokens off the machine.
const devOriginEnv = "TAPROOT_DEV_ANTHROPIC_URL"

func devOrigin() string {
	raw := strings.TrimRight(strings.TrimSpace(os.Getenv(devOriginEnv)), "/")
	if raw == "" {
		return anthropicOrigin
	}
	u, err := url.Parse(raw)
	if err != nil || !ingest.IsLoopbackURL(raw) || u.User != nil {
		log.WithField("env", devOriginEnv).Warn("taproot resets: ignoring a development Anthropic URL that is not a plain loopback URL")
		return anthropicOrigin
	}
	log.WithField("env", devOriginEnv).WithField("host", u.Host).Warn("taproot resets: development Anthropic URL in use")
	return raw
}

// UseProxy sends Anthropic requests the way the credential's proxied
// requests leave. It must run before Start.
func (s *Service) UseProxy(p *egress.Proxy) { s.client.proxy = p }

// AttachAuthManager receives the runtime credential manager once the server is built.
func (s *Service) AttachAuthManager(m *coreauth.Manager) {
	if m == nil {
		return
	}
	s.authMu.Lock()
	s.auths = m
	s.authMu.Unlock()
	s.signal()
}

func (s *Service) manager() authManager {
	s.authMu.RLock()
	defer s.authMu.RUnlock()
	return s.auths
}

// claudeAuths lists the Claude credentials, disabled ones included.
func (s *Service) claudeAuths() []*coreauth.Auth {
	m := s.manager()
	if m == nil {
		return nil
	}
	var out []*coreauth.Auth
	for _, a := range m.List() {
		if a != nil && strings.EqualFold(strings.TrimSpace(a.Provider), "claude") && a.EnsureIndex() != "" {
			out = append(out, a)
		}
	}
	return out
}

func (s *Service) findAuth(authIndex string) *coreauth.Auth {
	for _, a := range s.claudeAuths() {
		if a.EnsureIndex() == authIndex {
			return a
		}
	}
	return nil
}

// observe is ingest's quota hook; it runs on ingest's flush goroutine.
func (s *Service) observe(obs []ingest.QuotaObservation) {
	changed := false
	s.mu.Lock()
	for _, o := range obs {
		if o.Provider != "claude" {
			continue
		}
		k := quotaKey{o.AuthIndex, o.Window}
		if prev, ok := s.quota[k]; !ok || !o.ObservedAt.Before(prev.ObservedAt) {
			s.quota[k] = o
			changed = true
		}
	}
	s.mu.Unlock()
	if changed {
		s.signal()
	}
}

func (s *Service) signal() {
	select {
	case s.wake <- struct{}{}:
	default:
	}
}

// Start loads the stored state and runs the loop until ctx ends.
func (s *Service) Start(ctx context.Context) {
	if err := s.load(ctx); err != nil {
		log.WithError(err).Error("taproot resets: load state; automatic use stays off until the next start")
		return
	}
	go s.run(ctx)
}

func (s *Service) load(ctx context.Context) error {
	settings, err := s.repo.loadSettings(ctx)
	if err != nil {
		return err
	}
	choices, err := s.repo.loadChoices(ctx)
	if err != nil {
		return err
	}
	latest, err := s.usage.LatestQuota(ctx)
	if err != nil {
		return err
	}
	// A claim still pending was cut off mid-send by the last stop: it may
	// have reached Anthropic, so it is retried with its request ID as long
	// as that is still honored.
	unsettled, err := s.repo.unsettledClaims(ctx)
	if err != nil {
		return err
	}
	now := s.now()
	for _, c := range unsettled {
		if c.State == claimPending {
			c.State, c.UpdatedAt = claimUnknown, now
			c.Attempts = max(c.Attempts, 1)
			if errUpdate := s.repo.updateClaim(ctx, c); errUpdate != nil {
				return errUpdate
			}
		}
	}
	s.mu.Lock()
	s.settings = settings
	for _, c := range choices {
		s.choices[grantKey(c.AuthIndex, c.GrantID)] = c
	}
	for _, o := range latest {
		k := quotaKey{o.AuthIndex, o.Window}
		if prev, ok := s.quota[k]; o.Provider == "claude" && (!ok || o.ObservedAt.After(prev.ObservedAt)) {
			s.quota[k] = o
		}
	}
	s.loaded = true
	s.mu.Unlock()
	return nil
}

func (s *Service) run(ctx context.Context) {
	ticker := time.NewTicker(tickInterval)
	defer ticker.Stop()
	for {
		s.tick(ctx)
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		case <-s.wake:
		}
	}
}

func (s *Service) tick(ctx context.Context) {
	if ctx.Err() != nil || s.manager() == nil {
		return
	}
	now := s.now()
	s.readDue(ctx, now)
	s.retryUnknown(ctx, now)
	s.announceExpiredChoices(ctx, now)
	in, err := s.input(ctx, now)
	if err != nil {
		log.WithError(err).Warn("taproot resets: gather state")
		return
	}
	plan := Decide(in)
	// Claude is out and every reset looks blocked: that may be an old read.
	if plan.NeedsRead && s.forceRead(ctx, now, blockedReadGap, "") {
		if in, err = s.input(ctx, s.now()); err != nil {
			log.WithError(err).Warn("taproot resets: gather state")
			return
		}
		plan = Decide(in)
	}
	if plan.Fire == nil {
		return
	}
	// Spend only on a fresh, successful read of every account: a read hours
	// old may name a spent or expired grant, and a reset redeemed elsewhere
	// may have refilled an account the stored readings call out.
	if !s.freshFor(in, plan.Fire.AuthIndex, s.now()) {
		s.forceRead(ctx, s.now(), forceGap, plan.Fire.AuthIndex)
		if in, err = s.input(ctx, s.now()); err != nil {
			log.WithError(err).Warn("taproot resets: gather state")
			return
		}
		if plan = Decide(in); plan.Fire == nil {
			return
		}
		if !s.freshFor(in, plan.Fire.AuthIndex, s.now()) {
			log.Warn("taproot resets: could not read every Claude account's resets just now; using none until a read succeeds")
			return
		}
	}
	s.execute(ctx, *plan.Fire, in.Settings.Mode, in.Now)
}

// readable reports whether a credential's grants can be read: enabled, and
// not waiting for a sign-in. An account that waits for one may still serve
// on its access token, but its grants are not read, so they are not spent.
func readable(a *coreauth.Auth) bool {
	return !a.Disabled && a.Status != coreauth.StatusDisabled && !a.RequiresSignIn
}

// freshFor reports whether the decision in may spend a reset on authIndex
// now: that account's grant read succeeded within freshBeforeFire, and every
// other account that could serve either did too or has a stored weekly
// reading within quotaFresh that is newer than its last good grant read, so
// a reset redeemed on it elsewhere would show. A signed-out or disabled
// account can't serve whatever its quota, and one account whose reads keep
// failing doesn't stop the rest of the pool.
func (s *Service) freshFor(in Input, authIndex string, now time.Time) bool {
	states := map[string]string{}
	for _, a := range in.Accounts {
		states[a.AuthIndex] = a.State
	}
	auths := s.claudeAuths()
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, a := range auths {
		idx := a.EnsureIndex()
		if !readable(a) || states[idx] == stateSignedOut || states[idx] == stateDisabled {
			continue
		}
		st := s.statuses[idx]
		if st != nil && s.reads[idx].err == "" && now.Sub(st.ReadAt) <= freshBeforeFire {
			continue
		}
		if idx == authIndex {
			return false
		}
		o, ok := s.quota[quotaKey{idx, "seven_day"}]
		if !ok || now.Sub(o.ObservedAt) > quotaFresh || (st != nil && !st.ReadAt.Before(o.ObservedAt)) {
			return false
		}
	}
	return true
}

// readDue starts a background read of the accounts whose grants are due.
// One read runs at a time.
func (s *Service) readDue(ctx context.Context, now time.Time) {
	auths := s.claudeAuths()
	s.mu.Lock()
	if s.reading {
		s.mu.Unlock()
		return
	}
	var due []*coreauth.Auth
	present := map[string]bool{}
	for _, a := range auths {
		idx := a.EnsureIndex()
		present[idx] = true
		if !readable(a) {
			continue
		}
		interval := readInterval
		if s.hotLocked(idx, now) {
			interval = hotReadInterval
		}
		if r, ok := s.reads[idx]; !ok || now.Sub(r.at) >= interval {
			due = append(due, a)
			// Record the attempt now so a failure waits a full interval too.
			s.reads[idx] = readResult{at: now, err: r.err}
		}
	}
	for idx := range s.statuses {
		if !present[idx] {
			delete(s.statuses, idx)
			delete(s.reads, idx)
		}
	}
	if len(due) == 0 {
		s.mu.Unlock()
		return
	}
	s.reading = true
	s.mu.Unlock()
	go func() {
		defer func() {
			s.mu.Lock()
			s.reading = false
			s.mu.Unlock()
		}()
		for _, a := range due {
			if ctx.Err() != nil {
				return
			}
			s.readOne(ctx, a)
		}
		s.signal()
	}()
}

// hotLocked reports whether an account's grants should be read often:
// near or at its weekly limit, or holding a grant that ends within 2 hours.
func (s *Service) hotLocked(idx string, now time.Time) bool {
	if o, ok := s.quota[quotaKey{idx, "seven_day"}]; ok && (o.Utilization >= hotUtilization || o.Status == "rejected") {
		return true
	}
	if st := s.statuses[idx]; st != nil {
		for _, g := range st.Grants {
			if g.ResetsLeft > 0 && !g.EndsAt.IsZero() && g.EndsAt.After(now) && g.EndsAt.Sub(now) <= 2*time.Hour {
				return true
			}
		}
	}
	return false
}

// readOne reads one account's grants and reports whether the read succeeded.
func (s *Service) readOne(ctx context.Context, a *coreauth.Auth) bool {
	idx := a.EnsureIndex()
	st, err := s.client.readStatus(ctx, a, s.now)
	s.mu.Lock()
	defer s.mu.Unlock()
	r := s.reads[idx]
	r.at = s.now()
	if err != nil {
		r.err = err.Error()
		s.reads[idx] = r
		log.WithError(err).WithField("auth_index", idx).Debug("taproot resets: read reset grants")
		return false
	}
	r.err = ""
	s.reads[idx] = r
	s.statuses[idx] = st
	return true
}

// forceRead reads every readable Claude account now, unless a forced read
// ran within gap. An account whose last forced read failed is read again
// only after blockedReadGap, so a read that keeps failing is not retried
// every minute, except the account chosen for a claim, which is always read.
// It reports whether it read.
func (s *Service) forceRead(ctx context.Context, now time.Time, gap time.Duration, chosen string) bool {
	s.mu.Lock()
	if !s.forcedAt.IsZero() && now.Sub(s.forcedAt) < gap {
		s.mu.Unlock()
		return false
	}
	s.forcedAt = now
	failedAt := map[string]time.Time{}
	for k, v := range s.forceFails {
		failedAt[k] = v
	}
	s.mu.Unlock()
	for _, a := range s.claudeAuths() {
		idx := a.EnsureIndex()
		if !readable(a) {
			continue
		}
		if at, ok := failedAt[idx]; ok && idx != chosen && now.Sub(at) < blockedReadGap {
			continue
		}
		ok := s.readOne(ctx, a)
		s.mu.Lock()
		if ok {
			delete(s.forceFails, idx)
		} else {
			s.forceFails[idx] = now
		}
		s.mu.Unlock()
	}
	return true
}

// input gathers one decision's state from the caches, the journal, and ingest.
func (s *Service) input(ctx context.Context, now time.Time) (Input, error) {
	hist, err := s.historyAt(ctx, now)
	if err != nil {
		return Input{}, err
	}
	recentBurn, err := s.recentBurn(ctx, now)
	if err != nil {
		return Input{}, err
	}
	models, err := s.usage.ClientRequestModels(ctx, now.Add(-demandWindow), now)
	if err != nil {
		return Input{}, err
	}
	claims, err := s.repo.claimsSince(ctx, now.Add(-24*time.Hour))
	if err != nil {
		return Input{}, err
	}
	unsettled, err := s.repo.unsettledClaims(ctx)
	if err != nil {
		return Input{}, err
	}
	in := Input{Now: now, Burn: hist.burn, RecentBurn: recentBurn, Choices: map[string]Choice{}, Recent: map[string]bool{}, Refused: map[string]bool{}}
	for model, n := range models["claude"] {
		in.Demand += n
		if strings.Contains(strings.ToLower(model), "fable") {
			in.FableDemand += n
		}
	}
	in.InFlight = len(unsettled) > 0

	auths := s.claudeAuths()
	s.mu.Lock()
	in.Settings = s.settings
	for k, c := range s.choices {
		in.Choices[k] = c.Choice
	}
	var latest []ingest.QuotaObservation
	for _, o := range s.quota {
		latest = append(latest, o)
	}
	statuses := map[string]*Status{}
	for k, v := range s.statuses {
		statuses[k] = v
	}
	quota := map[quotaKey]ingest.QuotaObservation{}
	for k, v := range s.quota {
		quota[k] = v
	}
	s.mu.Unlock()

	dry := in.Settings.Mode == ModeDryRun
	for _, c := range claims {
		if c.DryRun != dry {
			continue
		}
		key := grantKey(c.AuthIndex, c.GrantID)
		if c.State == claimSimulated || (c.State == claimSettled && (c.Result == "reset" || c.Result == "already_used")) {
			in.Recent[key] = true
		}
		refusedClaim := c.State == claimSettled && c.Result != "reset" && c.Result != "already_used"
		// A refusal spent nothing, so it does not hold back other resets; it
		// holds only its own grant. A claim that failed before sending does
		// start the gap, so a failure that repeats is retried every gap,
		// not every tick.
		if !refusedClaim && c.CreatedAt.After(in.LastFire) {
			in.LastFire = c.CreatedAt
		}
		if refusedClaim && now.Sub(c.CreatedAt) < holdAfterRefusal {
			in.Refused[key] = true
		}
		if c.Trigger == "auto" && c.ByDefault && !refusedClaim && c.State != claimFailed {
			in.DefaultFires++
		}
		if c.State == claimAbandoned {
			if until := c.UpdatedAt.Add(pauseAfterUnknown); until.After(in.PausedUntil) {
				in.PausedUntil = until
			}
		}
	}

	canRead := map[string]bool{}
	for _, a := range auths {
		canRead[a.EnsureIndex()] = readable(a)
	}
	for _, acct := range status.Classify(auths, latest, now) {
		a := Account{AuthIndex: acct.AuthIndex, Label: acct.Name(), State: string(acct.State), Until: acct.Until, FableShare: -1, FillHours: -1}
		if v, ok := hist.fill[acct.AuthIndex]; ok {
			a.FillHours = v
		}
		a.Weekly = limitFrom(quota[quotaKey{acct.AuthIndex, "seven_day"}], now)
		a.Fable = limitFrom(quota[quotaKey{acct.AuthIndex, "seven_day_fable"}], now)
		a.FiveHour = limitFrom(quota[quotaKey{acct.AuthIndex, "five_hour"}], now)
		if st := statuses[acct.AuthIndex]; st != nil && canRead[acct.AuthIndex] {
			a.Status = st
			a.FableShare = st.FableShare
			mergeRead(&a, st, quota, now)
		}
		in.Accounts = append(in.Accounts, a)
	}
	return in, nil
}

// limitFrom turns a stored observation into a limit, with the alerts
// module's limit rule; nil when there is none.
func limitFrom(o ingest.QuotaObservation, now time.Time) *Limit {
	if o.AuthIndex == "" || o.Status == "no_limit" {
		return nil
	}
	at := o.Status == "rejected" || o.Utilization >= 1
	if !o.ResetsAt.IsZero() {
		at = at && o.ResetsAt.After(now)
	} else if o.PeriodSeconds > 0 {
		at = at && o.ObservedAt.Add(time.Duration(o.PeriodSeconds)*time.Second).After(now)
	}
	return &Limit{Utilization: o.Utilization, ResetsAt: o.ResetsAt, AtLimit: at}
}

// mergeRead lets a grant read newer than the stored readings speak for the
// account: right before a claim, it is the freshest view of the limits.
func mergeRead(a *Account, st *Status, quota map[quotaKey]ingest.QuotaObservation, now time.Time) {
	if !st.HasLimits {
		return
	}
	newer := func(window string) bool {
		o, ok := quota[quotaKey{a.AuthIndex, window}]
		return !ok || st.ReadAt.After(o.ObservedAt)
	}
	// A limit read before its window reset is not at its limit now.
	current := func(w *Window) bool { return w.ResetsAt.IsZero() || w.ResetsAt.After(now) }
	if st.Weekly != nil && newer("seven_day") {
		a.Weekly = &Limit{Utilization: st.Weekly.Utilization, ResetsAt: st.Weekly.ResetsAt,
			AtLimit: current(st.Weekly) && (st.exhausted("seven_day") || st.Weekly.Utilization >= 1)}
	}
	if st.Fable != nil && newer("seven_day_fable") {
		a.Fable = &Limit{Utilization: st.Fable.Utilization, ResetsAt: st.Fable.ResetsAt,
			AtLimit: current(st.Fable) && (st.exhausted("seven_day_overage_included") || st.exhausted("seven_day_fable") || st.Fable.Utilization >= 1)}
	}
	if newer("five_hour") {
		if st.FiveHour == nil {
			a.FiveHour = nil
		} else {
			a.FiveHour = &Limit{Utilization: st.FiveHour.Utilization, ResetsAt: st.FiveHour.ResetsAt,
				AtLimit: current(st.FiveHour) && (st.exhausted("five_hour") || st.FiveHour.Utilization >= 1)}
		}
	}
	if a.State != stateCooling && a.State != stateServing {
		return
	}
	limited := (a.Weekly != nil && a.Weekly.AtLimit) || (a.FiveHour != nil && a.FiveHour.AtLimit)
	switch {
	case a.State == stateServing && limited:
		a.State = stateCooling
		a.Until = time.Time{}
		for _, l := range []*Limit{a.Weekly, a.FiveHour} {
			if l != nil && l.AtLimit && l.ResetsAt.After(a.Until) {
				a.Until = l.ResetsAt
			}
		}
	case a.State == stateCooling && !limited && newer("seven_day"):
		// A read newer than the stored reading, with no limit reached: the
		// stored reading is stale, as after a reset redeemed elsewhere.
		a.State = stateServing
		a.Until = time.Time{}
	}
}

// historyAt returns the pool's burn and each account's last fill time,
// read from stored quota history at most every historyCacheTTL.
func (s *Service) historyAt(ctx context.Context, now time.Time) (historyCache, error) {
	s.mu.Lock()
	h := s.history
	s.mu.Unlock()
	if !h.at.IsZero() && now.Sub(h.at) < historyCacheTTL {
		return h, nil
	}
	series, err := s.usage.QuotaHistory(ctx, now.Add(-fillHistory), now)
	if err != nil {
		return historyCache{}, err
	}
	h = historyCache{at: now, burn: burnRate(series, now.Add(-burnWindow), now, time.Hour), fill: fillHours(series)}
	s.mu.Lock()
	s.history = h
	s.mu.Unlock()
	return h, nil
}

func (s *Service) recentBurn(ctx context.Context, now time.Time) (float64, error) {
	series, err := s.usage.QuotaHistory(ctx, now.Add(-recentBurnWindow), now)
	if err != nil {
		return 0, err
	}
	return burnRate(series, now.Add(-recentBurnWindow), now, 5*time.Minute), nil
}

// burnRate is the Claude pool's weekly use per hour in [from, to): each
// account's rises above the highest reading since its week began, summed.
// Counting only new highs ignores the jitter between precise header
// readings and whole-percent polls; a drop of more than 30 points is a week
// resetting or a reset spent and starts again. The span counts from the
// first reading in range, and at least minSpan.
func burnRate(series []ingest.QuotaSeries, from, to time.Time, minSpan time.Duration) float64 {
	total := 0.0
	first := to
	for _, sr := range series {
		if sr.Provider != "claude" || sr.Window != "seven_day" {
			continue
		}
		high := math.NaN()
		for _, p := range sr.Points {
			if p.T.Before(from) || !p.T.Before(to) {
				continue
			}
			if p.T.Before(first) {
				first = p.T
			}
			switch {
			case math.IsNaN(high) || p.Utilization < high-weekDrop:
				high = p.Utilization
			case p.Utilization > high:
				total += p.Utilization - high
				high = p.Utilization
			}
		}
	}
	hours := to.Sub(first).Hours()
	if total <= 0 || hours <= 0 {
		return 0
	}
	// A short span of history says little about a rate.
	return total / math.Max(hours, minSpan.Hours())
}

// fillHours is, per Claude account, how long its latest week that reached
// the limit took to get there: from the first reading of the week to the
// first reading at 99% or more. A week begins after one of the window's
// stored reset times, or at a drop of more than 30 points, which is also
// what a spent reset looks like.
func fillHours(series []ingest.QuotaSeries) map[string]float64 {
	out := map[string]float64{}
	for _, sr := range series {
		if sr.Provider != "claude" || sr.Window != "seven_day" || len(sr.Points) == 0 {
			continue
		}
		var start time.Time
		known := false
		next := 0
		for k, p := range sr.Points {
			passed := false
			for next < len(sr.Resets) && !p.T.Before(sr.Resets[next]) {
				next++
				passed = true
			}
			if passed || (k > 0 && p.Utilization < sr.Points[k-1].Utilization-weekDrop) || (k == 0 && p.Utilization < 0.05) {
				start, known = p.T, true
			}
			if known && p.Utilization >= 0.99 {
				out[sr.AuthIndex] = p.T.Sub(start).Hours()
				known = false
			}
		}
	}
	return out
}

// retryUnknown resends unknown claims with their own request IDs while
// Anthropic still honors them, and gives up after.
func (s *Service) retryUnknown(ctx context.Context, now time.Time) {
	unsettled, err := s.repo.unsettledClaims(ctx)
	if err != nil {
		log.WithError(err).Warn("taproot resets: read unsettled claims")
		return
	}
	for _, listed := range unsettled {
		if ctx.Err() != nil {
			return
		}
		s.fireMu.Lock()
		s.retryOne(ctx, listed.ID, now)
		s.fireMu.Unlock()
	}
}

// retryOne resends or abandons one unsettled claim, read again under fireMu
// so a copy taken before the lock never overwrites a newer outcome. With
// fireMu held no other send of it is in progress, so a pending row is one a
// stop or a failed write cut off, and counts as unknown.
func (s *Service) retryOne(ctx context.Context, id int64, now time.Time) {
	c, err := s.repo.claimByID(ctx, id)
	if err != nil {
		log.WithError(err).Warn("taproot resets: read claim")
		return
	}
	if c == nil || (c.State != claimPending && c.State != claimUnknown) {
		return
	}
	if now.Sub(c.CreatedAt) >= retryWindow {
		c.State, c.UpdatedAt = claimAbandoned, now
		c.Detail = "No answer settled the claim within the time its request ID is honored. Check the account's resets."
		if errUpdate := s.repo.updateClaim(ctx, *c); errUpdate != nil {
			log.WithError(errUpdate).Warn("taproot resets: abandon claim")
			return
		}
		log.WithField("auth_index", c.AuthIndex).Warn("taproot resets: a claim's outcome stayed unknown; automatic use pauses for 6 hours")
		// Posted for manual claims too: the reset may be spent, and the
		// dashboard that sent it may be gone.
		s.notify.Reset(alerts.ResetNotice{Outcome: alerts.ResetUnknown, Trigger: c.Trigger, AccountLabel: c.AccountLabel, GrantLabel: c.GrantLabel,
			Refill: c.Refill, Key: "reset:" + c.RequestID, At: now})
		s.invalidate(c.AuthIndex)
		return
	}
	if now.Before(c.UpdatedAt.Add(retryBackoff(c.Attempts))) {
		return
	}
	a := s.findAuth(c.AuthIndex)
	if a == nil {
		return
	}
	org, err := s.organization(ctx, a)
	if err != nil {
		return
	}
	// A pending or unknown row may have reached Anthropic, so this is a
	// resend whatever its count says, as after a stop mid-send.
	c.Attempts = max(c.Attempts, 1)
	ans, errClaim := s.client.claim(ctx, a, org, c.GrantID, c.RequestID)
	s.settle(ctx, a, c, ans, errClaim, true)
}

// announceExpiredChoices tells the user once when a "use when out" choice
// with an end time passed unused; it then acts as hold.
func (s *Service) announceExpiredChoices(ctx context.Context, now time.Time) {
	var expired []storedChoice
	s.mu.Lock()
	for k, c := range s.choices {
		if c.Mode == ChoiceUseWhenOut && !c.Until.IsZero() && !c.Until.After(now) && !c.ExpiredNotified {
			c.ExpiredNotified = true
			s.choices[k] = c
			expired = append(expired, c)
		}
	}
	s.mu.Unlock()
	if len(expired) == 0 {
		return
	}
	claims, err := s.repo.claimsSince(ctx, now.Add(-32*24*time.Hour))
	if err != nil {
		log.WithError(err).Warn("taproot resets: read claims")
		return
	}
	for _, c := range expired {
		if errMark := s.repo.markChoiceExpired(ctx, c.AuthIndex, c.GrantID, c.Until); errMark != nil {
			log.WithError(errMark).Warn("taproot resets: mark choice expired")
		}
		if s.grantUsed(c.AuthIndex, c.GrantID, claims) {
			continue
		}
		account, grant := s.labels(c.AuthIndex, c.GrantID)
		s.notify.Reset(alerts.ResetNotice{Outcome: alerts.ResetChoiceExpired, AccountLabel: account, GrantLabel: grant, Refill: -1,
			Key: "reset-choice:" + c.AuthIndex + ":" + c.GrantID + ":" + c.Until.UTC().Format(time.RFC3339), At: now})
	}
}

// grantUsed reports whether a grant was spent or simulated, or has no
// resets left, so an ended choice for it was not "unneeded".
func (s *Service) grantUsed(authIndex, grantID string, claims []claimRecord) bool {
	for _, c := range claims {
		if c.AuthIndex == authIndex && c.GrantID == grantID &&
			(c.State == claimSimulated || c.State == claimUnknown || c.State == claimAbandoned || (c.State == claimSettled && (c.Result == "reset" || c.Result == "already_used"))) {
			return true
		}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if st := s.statuses[authIndex]; st != nil {
		g := st.grant(grantID)
		return g == nil || g.ResetsLeft == 0
	}
	return false
}

// labels names an account by its email, else its credential label, and a
// grant by its label, for messages and the journal.
func (s *Service) labels(authIndex, grantID string) (account, grant string) {
	account, grant = authIndex, grantID
	for _, c := range status.Classify(s.claudeAuths(), nil, s.now()) {
		if c.AuthIndex == authIndex {
			account = c.Name()
		}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if st := s.statuses[authIndex]; st != nil {
		if g := st.grant(grantID); g != nil && g.Label != "" {
			grant = g.Label
		}
	}
	return account, grant
}

func (s *Service) organization(ctx context.Context, a *coreauth.Auth) (string, error) {
	idx := a.EnsureIndex()
	s.mu.Lock()
	e, ok := s.orgs[idx]
	s.mu.Unlock()
	if ok && s.now().Sub(e.at) < orgCacheTTL {
		return e.uuid, nil
	}
	uuid, err := s.client.readOrganization(ctx, a)
	if err != nil {
		return "", err
	}
	s.mu.Lock()
	s.orgs[idx] = orgEntry{uuid: uuid, at: s.now()}
	s.mu.Unlock()
	return uuid, nil
}

func newRequestID() (string, error) {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
}

// execute spends, or in a dry run records, the reset the engine chose at
// decidedAt. Under fireMu it checks the journal again: a claim sent since the
// decision, such as a manual redeem, may already have answered the outage.
func (s *Service) execute(ctx context.Context, cand Candidate, mode string, decidedAt time.Time) {
	s.fireMu.Lock()
	defer s.fireMu.Unlock()
	a := s.findAuth(cand.AuthIndex)
	if a == nil {
		return
	}
	if busy, err := s.claimedSince(ctx, decidedAt); err != nil || busy {
		if err != nil {
			log.WithError(err).Warn("taproot resets: read claims")
		}
		return
	}
	now := s.now()
	account, grant := s.labels(cand.AuthIndex, cand.GrantID)
	requestID, err := newRequestID()
	if err != nil {
		log.WithError(err).Error("taproot resets: make a request ID")
		return
	}
	rec := claimRecord{RequestID: requestID, AuthIndex: cand.AuthIndex, AccountLabel: account, GrantID: cand.GrantID, GrantLabel: grant,
		Trigger: cand.Trigger, ByDefault: cand.Default, Refill: cand.Refill, Detail: cand.Reason, CreatedAt: now, UpdatedAt: now}
	weekResets := s.weekResets(cand.AuthIndex)
	if mode == ModeDryRun {
		rec.DryRun, rec.State = true, claimSimulated
		if _, errInsert := s.repo.insertClaim(ctx, rec); errInsert != nil {
			log.WithError(errInsert).Warn("taproot resets: record dry run")
			return
		}
		log.WithFields(log.Fields{"auth_index": cand.AuthIndex, "grant": cand.GrantID, "trigger": cand.Trigger}).Info("taproot resets: dry run would use a reset")
		s.notify.Reset(alerts.ResetNotice{Outcome: alerts.ResetWouldUse, Trigger: cand.Trigger, AccountLabel: account, GrantLabel: grant, Why: cand.Reason,
			Refill: cand.Refill, WeekResetsAt: weekResets, Key: "reset:" + requestID, At: now})
		return
	}
	org, err := s.organization(ctx, a)
	if err != nil {
		rec.State, rec.Detail = claimFailed, "Couldn't read the account's organization, so nothing was sent."
		if _, errInsert := s.repo.insertClaim(ctx, rec); errInsert != nil {
			log.WithError(errInsert).Warn("taproot resets: record failed claim")
		}
		log.WithError(err).WithField("auth_index", cand.AuthIndex).Warn("taproot resets: read organization")
		s.notify.Reset(alerts.ResetNotice{Outcome: alerts.ResetFailed, Trigger: cand.Trigger, AccountLabel: account, GrantLabel: grant,
			Why: "Its organization could not be read. Taproot tries again after the gap between uses.", Refill: cand.Refill,
			Key: "reset-failed:" + cand.AuthIndex + ":" + cand.GrantID, At: now})
		return
	}
	rec.State = claimPending
	if rec.ID, err = s.repo.insertClaim(ctx, rec); err != nil {
		// Without the journal row a crash could resend under a new ID.
		log.WithError(err).Error("taproot resets: record claim; nothing sent")
		return
	}
	log.WithFields(log.Fields{"auth_index": cand.AuthIndex, "grant": cand.GrantID, "trigger": cand.Trigger}).Info("taproot resets: using a reset")
	ans, errClaim := s.client.claim(ctx, a, org, cand.GrantID, requestID)
	s.settle(ctx, a, &rec, ans, errClaim, true)
}

// weekResets is when the account's week resets, from the newer of its
// stored weekly reading and its last grant read.
func (s *Service) weekResets(authIndex string) time.Time {
	s.mu.Lock()
	defer s.mu.Unlock()
	o, ok := s.quota[quotaKey{authIndex, "seven_day"}]
	if st := s.statuses[authIndex]; st != nil && st.Weekly != nil && !st.Weekly.ResetsAt.IsZero() && (!ok || st.ReadAt.After(o.ObservedAt)) {
		return st.Weekly.ResetsAt
	}
	if ok {
		return o.ResetsAt
	}
	return time.Time{}
}

// settle records a claim's answer, and after a spent reset clears the
// account's cooldown and reads its usage again.
//
// The journal writes outlive ctx: a claim that went out must be recorded
// even when the dashboard that asked for it has gone.
func (s *Service) settle(ctx context.Context, a *coreauth.Auth, rec *claimRecord, ans claimAnswer, errClaim error, announce bool) {
	ctx = context.WithoutCancel(ctx)
	now := s.now()
	resend := rec.Attempts > 0
	rec.UpdatedAt = now
	spent := ans.Result == "reset" || ans.Result == "already_used"
	switch {
	case errors.Is(errClaim, errNotSent) && !resend:
		rec.State, rec.Detail = claimFailed, "The claim was not sent: "+errClaim.Error()
	case errClaim != nil:
		rec.Attempts++
		rec.State = claimUnknown
	case resend && !spent:
		// A refusal of a resend cannot prove the first send spent nothing:
		// a spent reset also looks refused when judged again.
		rec.Attempts++
		rec.State, rec.Reason = claimUnknown, "resend_answered_"+ans.Result
	default:
		rec.Attempts++
		rec.State, rec.Result, rec.Reason = claimSettled, ans.Result, ans.Reason
	}
	if err := s.repo.updateClaim(ctx, *rec); err != nil {
		log.WithError(err).Error("taproot resets: record claim outcome")
	}
	if rec.State != claimSettled {
		return
	}
	if spent {
		s.afterReset(ctx, a)
	}
	if !announce || rec.Trigger == "manual" {
		return
	}
	notice := alerts.ResetNotice{Trigger: rec.Trigger, AccountLabel: rec.AccountLabel, GrantLabel: rec.GrantLabel, Refill: rec.Refill,
		WeekResetsAt: s.weekResets(rec.AuthIndex), Key: "reset:" + rec.RequestID, At: now}
	if spent {
		notice.Outcome, notice.Why = alerts.ResetUsed, rec.Detail
	} else {
		notice.Outcome = alerts.ResetRefused
		notice.Why = "Anthropic answered " + ans.Result
		if ans.Reason != "" {
			notice.Why += " (" + ans.Reason + ")"
		}
		notice.Why += "."
	}
	s.notify.Reset(notice)
}

// afterReset clears the account's quota cooldown, as the dashboard's manual
// redeem does, records its usage again, and reads its grants again.
func (s *Service) afterReset(ctx context.Context, a *coreauth.Auth) {
	idx := a.EnsureIndex()
	if m := s.manager(); m != nil {
		if _, _, err := m.ResetQuota(coreauth.WithSkipPersist(ctx), a.ID); err != nil {
			log.WithError(err).WithField("auth_index", idx).Warn("taproot resets: clear cooldown after a reset")
		}
	}
	if err := s.usage.RefreshAccount(ctx, idx); err != nil {
		log.WithError(err).WithField("auth_index", idx).Info("taproot resets: read usage after a reset")
	}
	s.invalidate(idx)
	s.mu.Lock()
	s.forcedAt = time.Time{}
	s.mu.Unlock()
	s.signal()
}

// claimedSince reports whether a claim is unsettled, or one other than a
// failed one was made at or after t.
func (s *Service) claimedSince(ctx context.Context, t time.Time) (bool, error) {
	unsettled, err := s.repo.unsettledClaims(ctx)
	if err != nil || len(unsettled) > 0 {
		return len(unsettled) > 0, err
	}
	claims, err := s.repo.claimsSince(ctx, t)
	if err != nil {
		return false, err
	}
	for _, c := range claims {
		if c.State != claimFailed {
			return true, nil
		}
	}
	return false, nil
}

// invalidate makes the account's grants due for a read at the next tick.
func (s *Service) invalidate(authIndex string) {
	s.mu.Lock()
	delete(s.reads, authIndex)
	s.mu.Unlock()
}
