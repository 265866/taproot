package resets

import (
	"strings"
	"testing"
	"time"
)

var t0 = time.Date(2026, 12, 8, 14, 0, 0, 0, time.UTC)

func hrs(h float64) time.Duration { return time.Duration(h * float64(time.Hour)) }

// account builds a Claude account whose week resets in weekHours, at the
// weekly utilization given, holding the grants given.
func account(idx string, util, weekHours, fill float64, grants ...Grant) Account {
	a := Account{AuthIndex: idx, Label: idx, State: stateServing, FableShare: -1, FillHours: fill,
		Weekly: &Limit{Utilization: util, ResetsAt: t0.Add(hrs(weekHours)), AtLimit: util >= 1}}
	if util >= 1 {
		a.State, a.Until = stateCooling, a.Weekly.ResetsAt
	}
	a.Status = &Status{Eligible: true, Grants: grants, FableShare: -1, ReadAt: t0}
	return a
}

func weekly(id string, endsHours float64) Grant {
	return Grant{ID: id, Label: id, ResetsTotal: 1, ResetsLeft: 1, EndsAt: t0.Add(hrs(endsHours)), Clears: []string{"seven_day", "seven_day_overage_included"},
		UsableNow: true, Type: "weekly"}
}

func fable(id string, endsHours float64) Grant {
	return Grant{ID: id, Label: id, ResetsTotal: 1, ResetsLeft: 1, EndsAt: t0.Add(hrs(endsHours)), Clears: []string{"seven_day_overage_included"},
		UsableNow: true, Type: "full", GivesBackWeekly: true}
}

func baseInput(accounts ...Account) Input {
	s := DefaultSettings()
	s.Mode = ModeLive
	return Input{Now: t0, Settings: s, Accounts: accounts, Choices: map[string]Choice{}, Burn: 0.06, Demand: 5, Recent: map[string]bool{}, Refused: map[string]bool{}}
}

func mustFire(t *testing.T, p Plan, idx, grant string) {
	t.Helper()
	if p.Fire == nil {
		t.Fatalf("want %s/%s to fire, got state %q: %s", idx, grant, p.State, p.Line)
	}
	if p.Fire.AuthIndex != idx || p.Fire.GrantID != grant {
		t.Fatalf("want %s/%s, fired %s/%s (%s)", idx, grant, p.Fire.AuthIndex, p.Fire.GrantID, p.Line)
	}
}

func mustNotFire(t *testing.T, p Plan, state string) {
	t.Helper()
	if p.Fire != nil {
		t.Fatalf("want no fire, fired %s/%s: %s", p.Fire.AuthIndex, p.Fire.GrantID, p.Line)
	}
	if state != "" && p.State != state {
		t.Fatalf("want state %q, got %q: %s", state, p.State, p.Line)
	}
}

func TestOff(t *testing.T) {
	in := baseInput(account("a", 1, 100, 50, weekly("g", 50)))
	in.Settings.Mode = ModeOff
	mustNotFire(t, Decide(in), "off")
	in.Settings.Mode = ModeLive
	mustFire(t, Decide(in), "a", "g")
	if DefaultSettings().Mode != ModeLive {
		t.Fatal("automatic use starts live")
	}
}

func TestServingPoolDoesNotFire(t *testing.T) {
	in := baseInput(account("a", 1, 100, 50, weekly("g", 50)), account("b", 0.5, 30, 50))
	p := Decide(in)
	mustNotFire(t, p, "idle")
	if p.Next == nil || p.Next.GrantID != "g" {
		t.Fatalf("the plan should name the reset that goes first: %+v", p.Next)
	}
}

// The worked example from the design: both accounts out. A's reset expires
// 10 hours after A comes back, so keeping it wastes it; fire A and keep B's.
func TestAtRiskBeatsFurthestWindow(t *testing.T) {
	a := account("a", 1, 20, 54, weekly("ga", 30))
	b := account("b", 1, 120, 66, weekly("gb", 600))
	mustFire(t, Decide(baseInput(a, b)), "a", "ga")

	// With A's reset good for two months nothing is at risk: fire B, whose
	// refill lasts 5 days, and let A come back for free in 20 hours.
	a = account("a", 1, 20, 54, weekly("ga", 1440))
	mustFire(t, Decide(baseInput(a, b)), "b", "gb")
}

// The reason names the expiry, and claims a later need only when the
// account's times are known. Both cases rank as at risk.
func TestAtRiskReason(t *testing.T) {
	for name, tc := range map[string]struct {
		fill float64
		want string
	}{
		"known":   {54, "it expires in 30 h, before the account is likely to run out after its next weekly reset"},
		"unknown": {-1, "it expires in 30 h, and taproot can't tell yet whether it would last until the account runs out again"},
	} {
		t.Run(name, func(t *testing.T) {
			p := Decide(baseInput(account("a", 1, 20, tc.fill, weekly("g", 30))))
			mustFire(t, p, "a", "g")
			if !p.Grants[grantKey("a", "g")].AtRisk {
				t.Fatal("want at risk")
			}
			if !strings.Contains(p.Fire.Why, tc.want) || !strings.Contains(p.Fire.Reason, tc.want) {
				t.Fatalf("want %q in both sentences:\n%s\n%s", tc.want, p.Fire.Why, p.Fire.Reason)
			}
		})
	}
}

// The user's accounts on Dec 8: the full reset is at risk and refills a
// whole week; the Fable reset refills a quarter and lasts until March.
func TestUsersDecember(t *testing.T) {
	a := account("anthropic", 1, 147, 54, weekly("full-reset-2611", 48), fable("launch-fable", 2200))
	a.FableShare = 0.16
	b := account("anthropic1", 1, 38, 66, fable("launch-fable", 2200))
	b.FableShare = 0.26
	p := Decide(baseInput(a, b))
	mustFire(t, p, "anthropic", "full-reset-2611")
	if p.Fire.Refill != 1 || !strings.Contains(p.Line, "expire") {
		t.Fatalf("want a full refill, chosen because it would expire: %+v %s", p.Fire, p.Line)
	}
}

func TestWaitsWhenAnAccountComesBackSoon(t *testing.T) {
	in := baseInput(account("a", 1, 100, 50, weekly("g", 50)), account("b", 1, 0.5, 50))
	mustNotFire(t, Decide(in), "waiting")
	in.Settings.Margin = 10 * time.Minute
	mustFire(t, Decide(in), "a", "g")
}

func TestWaitsWithoutDemand(t *testing.T) {
	in := baseInput(account("a", 1, 100, 50, weekly("g", 50)))
	in.Demand = 0
	p := Decide(in)
	mustNotFire(t, p, "waiting")
	if !strings.Contains(p.Line, "no client") {
		t.Fatalf("line should say why: %s", p.Line)
	}
}

func TestHoldAndExpiredChoice(t *testing.T) {
	in := baseInput(account("a", 1, 100, 50, weekly("g", 50)))
	in.Choices[grantKey("a", "g")] = Choice{Mode: ChoiceHold}
	mustNotFire(t, Decide(in), "waiting")
	in.Choices[grantKey("a", "g")] = Choice{Mode: ChoiceUseWhenOut, Until: t0.Add(-time.Minute)}
	mustNotFire(t, Decide(in), "waiting")
	in.Choices[grantKey("a", "g")] = Choice{Mode: ChoiceUseWhenOut, Until: t0.Add(time.Hour)}
	mustFire(t, Decide(in), "a", "g")
}

// Fable resets are held unless the user chooses otherwise.
func TestFableDefaultsToHold(t *testing.T) {
	a := account("a", 1, 100, 50, fable("f", 2000))
	a.FableShare = 0.3
	in := baseInput(a)
	mustNotFire(t, Decide(in), "waiting")
	in.Choices[grantKey("a", "f")] = Choice{Mode: ChoiceUseWhenOut}
	p := Decide(in)
	mustFire(t, p, "a", "f")
	if p.Fire.Refill != 0.3 {
		t.Fatalf("a Fable reset refills Fable's share: %v", p.Fire.Refill)
	}
	a.FableShare = 0
	in.Accounts = []Account{a}
	p = Decide(in)
	mustNotFire(t, p, "waiting")
	if v := p.Grants[grantKey("a", "f")]; !strings.Contains(v.Blocked, "No Fable use") {
		t.Fatalf("want the reason shown: %+v", v)
	}
}

func TestDailyCapAppliesToDefaultsOnly(t *testing.T) {
	in := baseInput(account("a", 1, 100, 50, weekly("g", 50)))
	in.DefaultFires = 1
	mustNotFire(t, Decide(in), "waiting")
	in.Choices[grantKey("a", "g")] = Choice{Mode: ChoiceUseWhenOut}
	mustFire(t, Decide(in), "a", "g")
}

func TestGapAfterAFire(t *testing.T) {
	in := baseInput(account("a", 1, 100, 50, weekly("g", 50)))
	in.LastFire = t0.Add(-10 * time.Minute)
	mustNotFire(t, Decide(in), "waiting")
	in.LastFire = t0.Add(-31 * time.Minute)
	mustFire(t, Decide(in), "a", "g")
}

func TestInFlightAndPaused(t *testing.T) {
	in := baseInput(account("a", 1, 100, 50, weekly("g", 50)))
	in.InFlight = true
	mustNotFire(t, Decide(in), "in_flight")
	in.InFlight = false
	in.PausedUntil = t0.Add(time.Hour)
	mustNotFire(t, Decide(in), "paused")
}

func TestBlockedGrants(t *testing.T) {
	cases := map[string]func(*Account){
		"cooldown":     func(a *Account) { a.Status.CooldownUntil = t0.Add(time.Hour) },
		"not usable":   func(a *Account) { a.Status.Grants[0].UsableNow = false },
		"blocking":     func(a *Account) { a.Status.Grants[0].Blocking = []string{"five_hour"} },
		"none left":    func(a *Account) { a.Status.Grants[0].ResetsLeft = 0 },
		"paused":       func(a *Account) { a.Status.Grants[0].Paused = true },
		"expired":      func(a *Account) { a.Status.Grants[0].EndsAt = t0.Add(-time.Minute) },
		"ineligible":   func(a *Account) { a.Status.Eligible = false },
		"not started":  func(a *Account) { a.Status.Grants[0].StartsAt = t0.Add(time.Hour) },
		"signed out":   func(a *Account) { a.State = stateSignedOut },
		"five-hour on": func(a *Account) { a.FiveHour = &Limit{Utilization: 1, ResetsAt: t0.Add(4 * time.Hour), AtLimit: true} },
	}
	for name, mutate := range cases {
		t.Run(name, func(t *testing.T) {
			a := account("a", 1, 100, 50, weekly("g", 50))
			mutate(&a)
			in := baseInput(a)
			in.Refused = map[string]bool{}
			mustNotFire(t, Decide(in), "")
		})
	}
	in := baseInput(account("a", 1, 100, 50, weekly("g", 50)))
	in.Refused[grantKey("a", "g")] = true
	mustNotFire(t, Decide(in), "waiting")
}

// Firing just before the last account runs out avoids failed requests, but
// only with a grant that may be used before the limit.
func TestProjectedRunOut(t *testing.T) {
	in := baseInput(account("a", 0.99, 100, 50, weekly("g", 50)))
	in.RecentBurn = 0.3 // 1% in 2 minutes
	mustFire(t, Decide(in), "a", "g")
	in.RecentBurn = 0.05 // 1% in 12 minutes: not yet
	mustNotFire(t, Decide(in), "idle")
	in.RecentBurn = 0.3
	in.Accounts[0].Status.Grants[0].UseRequiresLimit = true
	mustNotFire(t, Decide(in), "")
}

func TestFableOut(t *testing.T) {
	a := account("a", 0.6, 100, 50, fable("f", 2000))
	a.FableShare = 0.5
	a.Fable = &Limit{Utilization: 1, ResetsAt: t0.Add(100 * time.Hour), AtLimit: true}
	in := baseInput(a)
	in.Choices[grantKey("a", "f")] = Choice{Mode: ChoiceUseWhenOut}
	mustNotFire(t, Decide(in), "idle")
	in.FableDemand = 3
	mustFire(t, Decide(in), "a", "f")
}

func TestBackstop(t *testing.T) {
	a := account("a", 0.6, 96, 50, weekly("g", 0.5))
	in := baseInput(a)
	in.Choices[grantKey("a", "g")] = Choice{Mode: ChoiceHold}
	p := Decide(in)
	mustFire(t, p, "a", "g")
	if p.Fire.Trigger != "backstop" {
		t.Fatalf("want the backstop: %+v", p.Fire)
	}
	in.Settings.Backstop = false
	mustNotFire(t, Decide(in), "idle")
	in.Settings.Backstop = true
	in.Accounts[0].Weekly.Utilization = 0.05
	mustNotFire(t, Decide(in), "idle")
	// The week resets in 2 hours, so the refill could barely be used.
	in.Accounts = []Account{account("a", 0.6, 2, 50, weekly("g", 0.5))}
	mustNotFire(t, Decide(in), "idle")
}

func TestFiveHourBlockNeedsAGrantThatClearsIt(t *testing.T) {
	a := account("a", 1, 100, 50, weekly("g", 50))
	a.FiveHour = &Limit{Utilization: 1, ResetsAt: t0.Add(3 * time.Hour), AtLimit: true}
	mustNotFire(t, Decide(baseInput(a)), "waiting")
	a.Status.Grants[0].Clears = append(a.Status.Grants[0].Clears, "five_hour")
	mustFire(t, Decide(baseInput(a)), "a", "g")
}

func TestSmallestResetThatCoversTheGap(t *testing.T) {
	// Neither at risk; both fully usable. Burn 0.06/h for the 10 h until B
	// is back needs 0.6: the Fable reset (0.3) can't cover it, so the
	// bigger one goes; with a 3 h gap (0.18), the Fable one suffices.
	a := account("a", 1, 100, 10, weekly("g", 2000))
	c := account("c", 1, 100, 10, fable("f", 2000))
	c.FableShare = 0.3
	b := account("b", 1, 10, 10)
	in := baseInput(a, c, b)
	in.Choices[grantKey("c", "f")] = Choice{Mode: ChoiceUseWhenOut}
	in.Settings.Margin = time.Minute
	mustFire(t, Decide(in), "a", "g")
	in.Accounts[2] = account("b", 1, 3, 10)
	mustFire(t, Decide(in), "c", "f")
}

func TestRecentGrantNotRepeated(t *testing.T) {
	in := baseInput(account("a", 1, 100, 50, weekly("g", 50)))
	in.Recent[grantKey("a", "g")] = true
	mustNotFire(t, Decide(in), "waiting")
}

func TestKindOf(t *testing.T) {
	cases := []struct {
		g    Grant
		want string
	}{
		{Grant{GivesBackWeekly: true, Type: "full"}, kindFable},
		{Grant{Type: "weekly"}, kindWeekly},
		{Grant{Type: "full"}, kindFull},
		{Grant{Type: "session"}, kindSession},
		{Grant{Clears: []string{"seven_day"}}, kindWeekly},
		{Grant{Clears: []string{"five_hour"}}, kindSession},
		{Grant{Clears: []string{"seven_day_cowork"}}, kindOther},
	}
	for _, c := range cases {
		if got := KindOf(c.g); got != c.want {
			t.Errorf("KindOf(%+v) = %s, want %s", c.g, got, c.want)
		}
	}
	if !DefaultChoice(kindFull).active(t0) || DefaultChoice(kindFable).active(t0) || DefaultChoice(kindOther).active(t0) {
		t.Fatal("defaults: full and weekly use when out, others hold")
	}
}

// With the daily cap used up, the plan still names the next reset and says
// why it waits, rather than claiming none is set to Use when out.
func TestIdleLineWithTheCapUsedUp(t *testing.T) {
	in := baseInput(account("a", 0.5, 100, 50, weekly("g", 50)))
	in.DefaultFires = 1
	p := Decide(in)
	if p.Next == nil || !strings.Contains(p.Line, "limited to 1 a day") || strings.Contains(p.Line, "No reset is set") {
		t.Fatalf("line: %s", p.Line)
	}
	if p.Fire != nil {
		t.Fatal("serving pool")
	}
}

func TestReasonDoesNotRepeatTheNames(t *testing.T) {
	p := Decide(baseInput(account("acct", 1, 100, 50, weekly("g", 50))))
	if p.Fire == nil || strings.Contains(p.Fire.Reason, "acct") || !strings.Contains(p.Fire.Why, "acct") {
		t.Fatalf("why %q reason %q", p.Fire.Why, p.Fire.Reason)
	}
}

// D18: the projected trigger never spends a reset on an account whose week
// resets within the margin, nor for less than the minimum refill.
func TestProjectedSkipsAWeekThatEndsSoon(t *testing.T) {
	in := baseInput(account("a", 0.99, 1.0/6, 50, weekly("g", 2000)))
	in.RecentBurn = 0.3
	mustNotFire(t, Decide(in), "")
	in.Accounts = []Account{account("a", 0.99, 100, 50, weekly("g", 2000)), account("b", 1, 50, 50)}
	in.Accounts[0].Weekly.ResetsAt = t0.Add(30 * time.Minute)
	mustNotFire(t, Decide(in), "")
}

// The floor applies to every automatic use: a week resetting in an hour
// gives the refill back for free.
func TestNoAutomaticUseBelowTheMinimumRefill(t *testing.T) {
	in := baseInput(account("a", 1, 1.1, 50, weekly("g", 480)))
	in.Settings.Margin = time.Minute
	in.Burn = 0.06
	p := Decide(in)
	mustNotFire(t, p, "waiting")
	in.Settings.MinRefill = 0.05
	mustFire(t, Decide(in), "a", "g")
}

// D19: with fill time unknown both resets are at risk; the floor drops the
// one whose refill can't be used, and a tie goes to the larger usable.
func TestUnknownFillStillPrefersUsableRefill(t *testing.T) {
	a := account("a", 1, 70.0/60, -1, weekly("ga", 300))
	b := account("b", 1, 100, -1, weekly("gb", 400))
	mustFire(t, Decide(baseInput(a, b)), "b", "gb")
}

// An account's Fable and weekly resets are separate: at the Fable limit the
// Fable reset goes, whatever other reset the account holds.
func TestFableResetDoesNotWaitForTheWeeklyOne(t *testing.T) {
	a := account("a", 0.6, 100, 50, weekly("w", 50), fable("f", 2000))
	a.FableShare = 0.5
	a.Fable = &Limit{Utilization: 1, ResetsAt: t0.Add(100 * time.Hour), AtLimit: true}
	in := baseInput(a)
	in.FableDemand = 3
	in.Choices[grantKey("a", "f")] = Choice{Mode: ChoiceUseWhenOut}
	p := Decide(in)
	mustFire(t, p, "a", "f")
	for _, id := range []string{"w", "f"} {
		if v := p.Grants[grantKey("a", id)]; v.Blocked != "" {
			t.Fatalf("%s is blocked: %s", id, v.Blocked)
		}
	}
	// On Hold, the Fable reset stays, and the weekly one is not spent for it.
	delete(in.Choices, grantKey("a", "f"))
	mustNotFire(t, Decide(in), "waiting")
}

// At the weekly limit with no Fable use to give back, only the weekly reset
// helps.
func TestFableResetWithNothingToGiveBack(t *testing.T) {
	a := account("a", 1, 100, 50, fable("f", 2000), weekly("w", 50))
	a.FableShare = 0
	in := baseInput(a)
	in.Choices[grantKey("a", "f")] = Choice{Mode: ChoiceUseWhenOut}
	p := Decide(in)
	mustFire(t, p, "a", "w")
	if v := p.Grants[grantKey("a", "f")]; !strings.Contains(v.Blocked, "No Fable use this week") {
		t.Fatalf("view: %+v", v)
	}
}

// Two resets of one kind on an account: the one that expires first goes.
func TestSameKindSpendsTheSoonestExpiry(t *testing.T) {
	mustFire(t, Decide(baseInput(account("a", 1, 100, 50, weekly("late", 2000), weekly("soon", 1000)))), "a", "soon")
}

// D21: use_requires_limit follows Anthropic's own at_limit, for every kind.
func TestUseRequiresLimitFollowsAnthropic(t *testing.T) {
	a := account("a", 0.6, 96, 50, weekly("g", 0.5))
	a.Status.Grants[0].UseRequiresLimit = true
	mustNotFire(t, Decide(baseInput(a)), "")
	a.Status.AtLimit = true
	mustFire(t, Decide(baseInput(a)), "a", "g")
}

// Fable-only exhaustion is for Fable resets: a full reset would spend a
// whole week's refill to unblock one model.
func TestFableOutNeverSpendsAFullReset(t *testing.T) {
	a := account("a", 0.4, 100, 50, weekly("g", 2000))
	a.Fable = &Limit{Utilization: 1, ResetsAt: t0.Add(100 * time.Hour), AtLimit: true}
	in := baseInput(a)
	in.FableDemand = 3
	p := Decide(in)
	mustNotFire(t, p, "")
}

func TestAllSignedOutSaysSo(t *testing.T) {
	a := account("a", 1, 100, 50, weekly("g", 50))
	a.State = stateSignedOut
	b := account("b", 0.2, 100, 50)
	b.State = stateDisabled
	p := Decide(baseInput(a, b))
	mustNotFire(t, p, "idle")
	if !strings.Contains(p.Line, "signed out or disabled") {
		t.Fatalf("line: %s", p.Line)
	}
}

// The idle line names the next reset by its kind, not Anthropic's long label.
func TestIdleLineNamesTheNextResetByKind(t *testing.T) {
	g := weekly("g", 50)
	g.Label = "One full limit reset (November 2026), a label long enough to wrap"
	p := Decide(baseInput(account("a", 0.3, 100, 50, g)))
	mustNotFire(t, p, "idle")
	if !strings.Contains(p.Line, "taproot uses its weekly reset on a first") || strings.Contains(p.Line, g.Label) {
		t.Fatalf("line: %s", p.Line)
	}
}

func TestBlockedResetsAreNotCalledUnset(t *testing.T) {
	a := account("a", 0.3, 100, 50, weekly("g", 50))
	a.Status.CooldownUntil = t0.Add(time.Hour)
	p := Decide(baseInput(a))
	if strings.Contains(p.Line, "No reset is set") || !strings.Contains(p.Line, "can be used right now") {
		t.Fatalf("line: %s", p.Line)
	}
}

// With nothing at risk and both refills fully usable, the account whose
// week ends sooner keeps its reset: it comes back for free sooner.
func TestTieKeepsTheResetOnTheAccountBackSooner(t *testing.T) {
	a := account("a", 1, 20, 54, weekly("ga", 1440))
	b := account("b", 1, 120, 66, weekly("gb", 2000))
	mustFire(t, Decide(baseInput(a, b)), "b", "gb")
}

func TestOutWithBlockedResetsAsksForARead(t *testing.T) {
	a := account("a", 1, 100, 50, weekly("g", 50))
	a.Status.Grants[0].UsableNow = false
	p := Decide(baseInput(a))
	if p.Fire != nil || !p.NeedsRead {
		t.Fatalf("plan: %+v", p)
	}
}
