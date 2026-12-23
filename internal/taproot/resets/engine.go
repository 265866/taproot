package resets

import (
	"fmt"
	"math"
	"sort"
	"strings"
	"time"
)

// Modes of the whole feature.
const (
	ModeOff  = "off"
	ModeLive = "live"
)

// Choices for one reset.
const (
	ChoiceHold       = "hold"
	ChoiceUseWhenOut = "use_when_out"
)

// Account states, as the status module names them.
const (
	stateServing   = "serving"
	stateCooling   = "cooling"
	stateSignedOut = "signed_out"
	stateDisabled  = "disabled"
)

// Grant kinds, following the dashboard: gives_back_weekly makes a Fable
// reset, then the grant's type, then what it clears.
const (
	kindFull    = "full"
	kindWeekly  = "weekly"
	kindFable   = "fable"
	kindSession = "session"
	kindOther   = "other"
)

const (
	// The dashboard's "How it works" (resets.json, resets.how) states these
	// limits in words; change it with them.

	// backstopWithin is how long before a reset expires the backstop may use it.
	backstopWithin = time.Hour
	// fireGap is the shortest time between two automatic uses, so one
	// outage cannot chain through every reset before readings catch up.
	fireGap = 30 * time.Minute
	// minFableShare is the least Fable share a Fable reset must give back to
	// be worth using.
	minFableShare = 0.02
	// projectedNear is how full the last serving account must be before a
	// reset on it may fire ahead of the limit.
	projectedNear = 0.9
)

// Settings are the feature's global settings.
type Settings struct {
	Mode      string
	Backstop  bool
	Margin    time.Duration
	Lead      time.Duration
	MinRefill float64
	DailyCap  int
}

// DefaultSettings ship with the feature: live, since resets on their default
// choice are spent only when every account is out.
func DefaultSettings() Settings {
	return Settings{Mode: ModeLive, Backstop: true, Margin: time.Hour, Lead: 3 * time.Minute, MinRefill: 0.2, DailyCap: 1}
}

// Choice is one reset's setting.
type Choice struct {
	Mode    string
	Until   time.Time
	Default bool
}

// active reports whether the choice says "use when out" right now.
func (c Choice) active(now time.Time) bool {
	return c.Mode == ChoiceUseWhenOut && (c.Until.IsZero() || c.Until.After(now))
}

// Limit is one quota window of an account.
type Limit struct {
	Utilization float64
	ResetsAt    time.Time
	AtLimit     bool
}

// Account is one Claude credential as the engine sees it.
type Account struct {
	AuthIndex string
	Label     string
	State     string
	// Until is when a cooling account serves again; zero when unknown.
	Until    time.Time
	Weekly   *Limit
	Fable    *Limit
	FiveHour *Limit
	// FableShare is Fable's share of the weekly limit, 0..1, or negative when unknown.
	FableShare float64
	// FillHours is how long the account's last full week took to fill, or
	// negative when it has not filled within the stored history.
	FillHours float64
	// Status is the last reset-grant read, or nil.
	Status *Status
}

// Input is everything one decision looks at.
type Input struct {
	Now      time.Time
	Settings Settings
	Accounts []Account
	// Choices maps grantKey(authIndex, grantID) to an explicit choice.
	Choices map[string]Choice
	// Burn is the pool's use per hour over recent days, in accounts (1 is
	// one account's week). RecentBurn is the same over the last minutes.
	// Zero means unknown.
	Burn       float64
	RecentBurn float64
	// Demand and FableDemand count Claude client requests, and those for a
	// Fable model, in the last few minutes, refused ones included.
	Demand      int64
	FableDemand int64
	// InFlight is set while a claim's outcome is not settled.
	InFlight bool
	// PausedUntil follows a claim whose outcome stayed unknown.
	PausedUntil time.Time
	// LastFire is the latest claim sent or failed before sending, manual
	// ones included.
	LastFire time.Time
	// DefaultFires counts automatic uses of resets on their default choice
	// in the last 24 hours, which DailyCap bounds.
	DefaultFires int
	// Recent lists grants spent in the last day, which a read may not show yet.
	Recent map[string]bool
	// Refused lists grants Anthropic refused in the last few hours.
	Refused map[string]bool
}

// GrantView is what the page shows of one grant.
type GrantView struct {
	Kind        string
	Automatable bool
	Refill      float64 // negative when unknown
	Usable      float64 // negative when unknown
	AtRisk      bool
	Choice      Choice
	// Blocked says why the grant can't be used now, or "".
	Blocked string
}

// Candidate is a reset the engine chose to use.
type Candidate struct {
	AuthIndex string
	GrantID   string
	Trigger   string // "auto" or "backstop"
	Refill    float64
	Default   bool
	// Why is the page's sentence; Reason says the same without naming the
	// reset and account, for a message that names them already.
	Why    string
	Reason string
}

// Plan is one decision.
type Plan struct {
	State string // off, idle, waiting, ready, in_flight, paused
	Line  string
	Fire  *Candidate
	// Next names the reset that would go first if Claude ran out now.
	Next   *Candidate
	Grants map[string]GrantView
	// NeedsRead asks for a fresh grant read: Claude is out and every reset
	// looks blocked, but that may be an old read.
	NeedsRead bool
}

func grantKey(authIndex, grantID string) string { return authIndex + "\x00" + grantID }

// KindOf classifies a grant the way the dashboard does.
func KindOf(g Grant) string {
	if g.GivesBackWeekly {
		return kindFable
	}
	switch g.Type {
	case kindSession, kindWeekly, kindFull:
		return g.Type
	}
	if contains(g.Clears, "seven_day") {
		return kindWeekly
	}
	if contains(g.Clears, "five_hour") && len(g.Clears) == 1 {
		return kindSession
	}
	return kindOther
}

// automatable kinds are the ones whose refill the engine can measure in weeks.
func automatable(kind string) bool {
	return kind == kindFull || kind == kindWeekly || kind == kindFable
}

// DefaultChoice is a reset's choice until the user sets one: full and weekly
// resets expire in weeks and are used when out; Fable resets refill only part
// of a week and last months, so they are held.
func DefaultChoice(kind string) Choice {
	if kind == kindFull || kind == kindWeekly {
		return Choice{Mode: ChoiceUseWhenOut, Default: true}
	}
	return Choice{Mode: ChoiceHold, Default: true}
}

func contains(list []string, v string) bool {
	for _, x := range list {
		if x == v {
			return true
		}
	}
	return false
}

func hoursUntil(t, now time.Time) float64 {
	if t.IsZero() {
		return math.Inf(1)
	}
	return t.Sub(now).Hours()
}

// refillFor is how much of a week g gives back on a, or negative when g
// does nothing for a now.
func refillFor(a Account, g Grant, kind string) float64 {
	switch kind {
	case kindFable:
		return a.FableShare
	case kindFull, kindWeekly:
		if a.Weekly == nil {
			return -1
		}
		return a.Weekly.Utilization
	}
	return -1
}

// usableRefill bounds a refill by what the pool can burn before the
// account's week resets anyway, since a reset does not move that date.
func usableRefill(refill, burn float64, a Account, now time.Time) float64 {
	if refill < 0 {
		return refill
	}
	if burn <= 0 || a.Weekly == nil || a.Weekly.ResetsAt.IsZero() {
		return refill
	}
	return math.Min(refill, math.Max(0, burn*hoursUntil(a.Weekly.ResetsAt, now)))
}

// atRisk reports whether g can't be saved for a later week: it ends before
// its account could come back and fill up again. It says nothing about this
// week, when the account may still run out in time to use g. Unknown times
// count as at risk.
func atRisk(a Account, g Grant, now time.Time) bool {
	if g.EndsAt.IsZero() {
		return false
	}
	if !refillTimeKnown(a) {
		return true
	}
	return hoursUntil(g.EndsAt, now) < hoursUntil(a.Weekly.ResetsAt, now)+a.FillHours
}

// refillTimeKnown reports whether a's next weekly reset and the time it takes
// to fill a week are both known. The dashboard's holdNote tests the same.
func refillTimeKnown(a Account) bool {
	return a.FillHours >= 0 && a.Weekly != nil && !a.Weekly.ResetsAt.IsZero()
}

// blocker is why a grant cannot be spent at all right now, from its last read.
func blocker(st *Status, g Grant, now time.Time) string {
	switch {
	case !st.Eligible:
		return "Anthropic says this account can't use resets now."
	case g.ResetsLeft <= 0:
		return "No resets left on this grant."
	case g.Paused:
		return "Anthropic paused this grant."
	case !g.StartsAt.IsZero() && g.StartsAt.After(now):
		return "This grant hasn't started yet."
	case !g.EndsAt.IsZero() && !g.EndsAt.After(now):
		return "This grant has expired."
	case st.CooldownUntil.After(now):
		return "Anthropic allows another reset on this account in " + roughDuration(st.CooldownUntil.Sub(now)) + "."
	case !g.UsableNow:
		return "Anthropic says this grant can't be used right now."
	case g.UseRequiresLimit && !st.AtLimit:
		return "This reset can be used only once the account is at its limit."
	case len(g.Blocking) > 0:
		return "The account is at a limit this grant doesn't refill (" + strings.Join(g.Blocking, ", ") + ")."
	}
	return ""
}

type scored struct {
	Candidate
	usable  float64
	atRisk  bool
	endsAt  time.Time
	weekEnd time.Time
}

// Decide is the whole policy. It reads only its input.
func Decide(in Input) Plan {
	now := in.Now
	plan := Plan{Grants: map[string]GrantView{}}
	byIndex := map[string]Account{}
	for _, a := range in.Accounts {
		byIndex[a.AuthIndex] = a
		if a.Status == nil {
			continue
		}
		for _, g := range a.Status.Grants {
			kind := KindOf(g)
			key := grantKey(a.AuthIndex, g.ID)
			choice, ok := in.Choices[key]
			if !ok {
				choice = DefaultChoice(kind)
			}
			refill := refillFor(a, g, kind)
			view := GrantView{
				Kind: kind, Automatable: automatable(kind),
				Refill: refill, Usable: usableRefill(refill, in.Burn, a, now), AtRisk: atRisk(a, g, now), Choice: choice,
				Blocked: blocker(a.Status, g, now),
			}
			if view.Blocked == "" && in.Refused[key] {
				view.Blocked = "Anthropic refused this reset recently, so taproot waits a few hours before trying it again."
			}
			if view.Blocked == "" && kind == kindFable && a.FableShare >= 0 && a.FableShare < minFableShare {
				view.Blocked = "No Fable use this week to give back."
			}
			plan.Grants[key] = view
		}
	}
	plan.Next = nextIfOut(in, plan.Grants)

	if in.Settings.Mode != ModeLive {
		plan.State, plan.Line = "off", "Automatic use is off. Resets are spent only when you redeem one."
		return plan
	}
	if in.InFlight {
		plan.State, plan.Line = "in_flight", "A claim is waiting for Anthropic's answer; taproot uses nothing else until it settles."
		return plan
	}
	if in.PausedUntil.After(now) {
		plan.State = "paused"
		plan.Line = fmt.Sprintf("A claim's outcome stayed unknown, so taproot uses no reset for another %s.", roughDuration(in.PausedUntil.Sub(now)))
		return plan
	}

	if c := backstop(in, plan.Grants); c != nil {
		plan.State, plan.Fire = "ready", c
		plan.Line = c.Why
		return plan
	}

	situation, until := poolSituation(in)
	if situation == "" && !anyUsable(in.Accounts) {
		plan.State = "idle"
		plan.Line = "No Claude account can serve, and none comes back on its own (each is signed out or disabled), so a reset wouldn't help."
		return plan
	}
	if situation == "" {
		plan.State = "idle"
		plan.Line = idleLine(plan.Next, byIndex, now, anyActive(in, plan.Grants))
		if plan.Next != nil && plan.Next.Default && in.DefaultFires >= in.Settings.DailyCap {
			plan.Line += fmt.Sprintf(" Resets on their default setting are limited to %d a day and that's used up, so it waits unless you set it to Use when out yourself.", in.Settings.DailyCap)
		}
		return plan
	}
	if !until.IsZero() && until.Sub(now) <= in.Settings.Margin {
		plan.State = "waiting"
		plan.Line = fmt.Sprintf("Claude is out, but an account is back on its own in %s, so taproot waits.", roughDuration(until.Sub(now)))
		return plan
	}
	demand := in.Demand
	if situation == "fable" {
		demand = in.FableDemand
	}
	if demand <= 0 {
		plan.State, plan.Line = "waiting", "Claude is out, but no client sent a request in the last 10 minutes, so taproot waits."
		if situation == "fable" {
			plan.Line = "Every account is at its Fable limit, but no client asked for Fable in the last 10 minutes, so taproot waits."
		}
		return plan
	}
	if !in.LastFire.IsZero() && now.Sub(in.LastFire) < fireGap {
		plan.State = "waiting"
		plan.Line = fmt.Sprintf("A reset was used %s ago; taproot waits %s between uses.", roughDuration(now.Sub(in.LastFire)), roughDuration(fireGap))
		return plan
	}
	bridge := math.Inf(1)
	if !until.IsZero() && in.Burn > 0 {
		bridge = in.Burn * until.Sub(now).Hours()
	}
	cands := candidates(in, plan.Grants, situation, false)
	if len(cands) == 0 {
		plan.State, plan.NeedsRead = "waiting", anyBlockedActive(in, plan.Grants)
		plan.Line = "Claude is out, and no reset set to Use when out can refill it now."
		if !anyActive(in, plan.Grants) {
			plan.Line = "Claude is out, and no reset is set to Use when out."
		}
		return plan
	}
	best := rank(cands, bridge)
	plan.State, plan.Fire = "ready", &best.Candidate
	plan.Line = best.Why
	return plan
}

// poolSituation says whether the pool is out ("out"), out for Fable only
// ("fable"), about to run out ("projected"), or fine (""), and when the
// first account that is out comes back on its own (zero when unknown or
// none).
func poolSituation(in Input) (string, time.Time) {
	var serving, cooling []Account
	for _, a := range in.Accounts {
		switch a.State {
		case stateServing:
			serving = append(serving, a)
		case stateCooling:
			cooling = append(cooling, a)
		}
	}
	earliest := func(list []Account, pick func(Account) time.Time) time.Time {
		var first time.Time
		for _, a := range list {
			t := pick(a)
			if !t.IsZero() && t.After(in.Now) && (first.IsZero() || t.Before(first)) {
				first = t
			}
		}
		return first
	}
	if len(serving) == 0 {
		if len(cooling) == 0 {
			return "", time.Time{}
		}
		return "out", earliest(cooling, func(a Account) time.Time { return a.Until })
	}
	fableOut := in.FableDemand > 0
	for _, a := range serving {
		if a.Fable == nil || !a.Fable.AtLimit {
			fableOut = false
		}
	}
	if fableOut {
		return "fable", earliest(serving, func(a Account) time.Time { return a.Fable.ResetsAt })
	}
	if in.RecentBurn > 0 {
		left := 0.0
		for _, a := range serving {
			if a.Weekly == nil {
				left++
				continue
			}
			left += math.Max(0, 1-a.Weekly.Utilization)
		}
		if left/in.RecentBurn*float64(time.Hour) <= float64(in.Settings.Lead) {
			return "projected", earliest(cooling, func(a Account) time.Time { return a.Until })
		}
	}
	return "", time.Time{}
}

// candidates lists the resets that would refill what is out. With
// hypothetical set, it assumes every account is out, for the plan line.
func candidates(in Input, views map[string]GrantView, situation string, hypothetical bool) []scored {
	var out []scored
	for _, a := range in.Accounts {
		if a.Status == nil || a.State == stateDisabled || a.State == stateSignedOut {
			continue
		}
		for _, g := range a.Status.Grants {
			key := grantKey(a.AuthIndex, g.ID)
			v := views[key]
			if !v.Automatable || v.Blocked != "" || !v.Choice.active(in.Now) || in.Recent[key] {
				continue
			}
			if !hypothetical && v.Choice.Default && in.DefaultFires >= in.Settings.DailyCap {
				continue
			}
			refill := v.Refill
			if !hypothetical {
				switch situation {
				case "out":
					if a.State != stateCooling || a.Weekly == nil || !a.Weekly.AtLimit {
						continue
					}
					if a.FiveHour != nil && a.FiveHour.AtLimit && !contains(g.Clears, "five_hour") {
						continue
					}
				case "fable":
					// A full or weekly reset would spend a whole week's refill to
					// unblock one model; only a Fable reset is meant for this.
					if a.State != stateServing || a.Fable == nil || !a.Fable.AtLimit || v.Kind != kindFable {
						continue
					}
				case "projected":
					if a.State != stateServing || g.UseRequiresLimit || a.Weekly == nil || a.Weekly.Utilization < projectedNear ||
						(!a.Weekly.ResetsAt.IsZero() && a.Weekly.ResetsAt.Sub(in.Now) <= in.Settings.Margin) {
						continue
					}
				}
			} else if v.Kind == kindFull || v.Kind == kindWeekly {
				refill = 1
			}
			if refill <= 0 {
				continue
			}
			usable := usableRefill(refill, in.Burn, a, in.Now)
			// Never spend a reset for less than the minimum refill: a week
			// that resets soon gives it back for free.
			if usable < in.Settings.MinRefill {
				continue
			}
			c := scored{
				Candidate: Candidate{AuthIndex: a.AuthIndex, GrantID: g.ID, Trigger: "auto", Refill: refill, Default: v.Choice.Default},
				usable:    usable, atRisk: v.AtRisk, endsAt: g.EndsAt,
			}
			if a.Weekly != nil {
				c.weekEnd = a.Weekly.ResetsAt
			}
			c.Why, c.Reason = whyLine(a, g, c, situation, in.Now)
			out = append(out, c)
		}
	}
	return out
}

// rank picks one: a reset at risk of expiring unused first, soonest expiry
// first; then one whose whole refill can be used before its week resets,
// the smallest that covers the gap until an account is back (keeping the
// bigger ones), else the largest; then the least waste.
func rank(cands []scored, bridge float64) scored {
	sort.SliceStable(cands, func(x, y int) bool {
		a, b := cands[x], cands[y]
		if a.atRisk != b.atRisk {
			return a.atRisk
		}
		if a.atRisk {
			if !a.endsAt.Equal(b.endsAt) {
				return earlier(a.endsAt, b.endsAt)
			}
			return a.usable > b.usable
		}
		aFull, bFull := a.usable >= a.Refill-0.01, b.usable >= b.Refill-0.01
		if aFull != bFull {
			return aFull
		}
		if aFull {
			aCovers, bCovers := a.Refill >= bridge, b.Refill >= bridge
			if aCovers != bCovers {
				return aCovers
			}
			if aCovers && a.Refill != b.Refill {
				return a.Refill < b.Refill
			}
			if !aCovers && a.Refill != b.Refill {
				return a.Refill > b.Refill
			}
			// The account whose week ends sooner comes back for free sooner.
			if !a.weekEnd.Equal(b.weekEnd) {
				return later(a.weekEnd, b.weekEnd)
			}
			return earlier(a.endsAt, b.endsAt)
		}
		wa, wb := a.Refill-a.usable, b.Refill-b.usable
		if wa != wb {
			return wa < wb
		}
		return earlier(a.endsAt, b.endsAt)
	})
	return cands[0]
}

func earlier(a, b time.Time) bool {
	if a.IsZero() != b.IsZero() {
		return !a.IsZero()
	}
	return a.Before(b)
}

// later prefers a known time over an unknown one, then the later.
func later(a, b time.Time) bool {
	if a.IsZero() != b.IsZero() {
		return !a.IsZero()
	}
	return a.After(b)
}

func anyUsable(accounts []Account) bool {
	for _, a := range accounts {
		if a.State == stateServing || a.State == stateCooling {
			return true
		}
	}
	return false
}

// anyBlockedActive reports whether some reset set to Use when out is blocked
// by what Anthropic last said, which a fresh read could change.
func anyBlockedActive(in Input, views map[string]GrantView) bool {
	for k, v := range views {
		if v.Automatable && v.Choice.active(in.Now) && v.Blocked != "" && !in.Refused[k] {
			return true
		}
	}
	return false
}

// anyActive reports whether some automatable reset is set to Use when out now.
func anyActive(in Input, views map[string]GrantView) bool {
	for _, v := range views {
		if v.Automatable && v.Choice.active(in.Now) {
			return true
		}
	}
	return false
}

// backstop picks a reset that expires within the hour and still refills
// enough to matter, whatever its choice: kept, it would be lost.
func backstop(in Input, views map[string]GrantView) *Candidate {
	if !in.Settings.Backstop {
		return nil
	}
	var best *scored
	for _, a := range in.Accounts {
		if a.Status == nil || a.State == stateDisabled || a.State == stateSignedOut {
			continue
		}
		for _, g := range a.Status.Grants {
			key := grantKey(a.AuthIndex, g.ID)
			v := views[key]
			if !v.Automatable || v.Blocked != "" || g.EndsAt.IsZero() || in.Recent[key] {
				continue
			}
			left := g.EndsAt.Sub(in.Now)
			if left <= 0 || left > backstopWithin {
				continue
			}
			usable := usableRefill(v.Refill, in.Burn, a, in.Now)
			if v.Refill < 0 || usable < in.Settings.MinRefill {
				continue
			}
			if best == nil || g.EndsAt.Before(best.endsAt) {
				c := scored{Candidate: Candidate{AuthIndex: a.AuthIndex, GrantID: g.ID, Trigger: "backstop", Refill: v.Refill, Default: v.Choice.Default}, usable: usable, endsAt: g.EndsAt}
				c.Why = fmt.Sprintf("%s on %s expires in %s unused, and using it now gives back about %d%% of a week that can still be used before the week resets.",
					grantName(g), a.Label, roughDuration(left), pct(usable))
				c.Reason = fmt.Sprintf("It expires in %s unused, and using it now gives back about %d%% of a week that can still be used before the week resets.",
					roughDuration(left), pct(usable))
				best = &c
			}
		}
	}
	if best == nil {
		return nil
	}
	return &best.Candidate
}

// nextIfOut is the reset that would go first if every account ran out now.
func nextIfOut(in Input, views map[string]GrantView) *Candidate {
	cands := candidates(in, views, "out", true)
	if len(cands) == 0 {
		return nil
	}
	best := rank(cands, math.Inf(1))
	return &best.Candidate
}

func idleLine(next *Candidate, byIndex map[string]Account, now time.Time, active bool) string {
	if next == nil && active {
		return "Claude is serving. No reset set to Use when out can be used right now."
	}
	if next == nil {
		return "Claude is serving. No reset is set to Use when out, so taproot won't spend one when Claude runs out."
	}
	a := byIndex[next.AuthIndex]
	g := a.Status.grant(next.GrantID)
	if g == nil {
		return "Claude is serving."
	}
	line := fmt.Sprintf("Claude is serving. If every account runs out, taproot uses %s on %s first", kindPhrase(KindOf(*g)), a.Label)
	if !g.EndsAt.IsZero() {
		line += fmt.Sprintf(" (it expires in %s)", roughDuration(g.EndsAt.Sub(now)))
	}
	return line + "."
}

func whyLine(a Account, g Grant, c scored, situation string, now time.Time) (why, reason string) {
	what := "Every Claude account is out"
	switch situation {
	case "fable":
		what = "Every Claude account is at its Fable limit and clients are asking for Fable"
	case "projected":
		what = "The last Claude account with quota runs out within minutes"
	}
	because := "its whole refill can be used before its week resets"
	switch {
	case c.atRisk && refillTimeKnown(a):
		because = fmt.Sprintf("it expires in %s, before the account is likely to run out after its next weekly reset", roughDuration(g.EndsAt.Sub(now)))
	case c.atRisk:
		because = fmt.Sprintf("it expires in %s, and taproot can't tell yet whether it would last until the account runs out again", roughDuration(g.EndsAt.Sub(now)))
	case c.usable < c.Refill-0.01:
		because = "it wastes the least of its refill before its week resets"
	}
	why = fmt.Sprintf("%s, so taproot uses %s on %s, because %s. It gives back about %d%% of a week.", what, grantName(g), a.Label, because, pct(c.usable))
	reason = fmt.Sprintf("%s. It was chosen because %s, and it gives back about %d%% of a week.", what, because, pct(c.usable))
	return why, reason
}

// kindPhrase names a reset by its kind, for the page's one status line,
// where Anthropic's labels run long.
func kindPhrase(kind string) string {
	switch kind {
	case kindFull:
		return "its full reset"
	case kindWeekly:
		return "its weekly reset"
	case kindFable:
		return "its Fable reset"
	}
	return "a reset"
}

func grantName(g Grant) string {
	if g.Label != "" {
		return "“" + g.Label + "”"
	}
	return "grant " + g.ID
}

func pct(v float64) int {
	if v < 0 {
		return 0
	}
	return int(math.Round(v * 100))
}

// roughDuration names a duration the way the dashboard's sentences do.
func roughDuration(d time.Duration) string {
	if d < time.Minute {
		return "under a minute"
	}
	if d < time.Hour {
		return fmt.Sprintf("%d min", int(d.Minutes()))
	}
	h := int(d.Hours())
	if h < 48 {
		if m := int(d.Minutes()) % 60; m > 0 && h < 10 {
			return fmt.Sprintf("%d h %d min", h, m)
		}
		return fmt.Sprintf("%d h", h)
	}
	return fmt.Sprintf("%d days", h/24)
}
