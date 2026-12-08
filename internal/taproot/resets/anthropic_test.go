package resets

import (
	"strings"
	"testing"
	"time"
)

// statusFixture has the shape of a real usage response read on 2026-12-08,
// with the event properties and unrelated keys left out.
const statusFixture = `{
 "five_hour": null,
 "seven_day": {"utilization": 100.0, "resets_at": "2026-12-10T12:00:00.105988+00:00"},
 "cedar_ember": {
  "eligible": true, "ineligible_reason": null, "at_limit": true, "exhausted": ["seven_day"],
  "grants": [
   {"id": "full-reset-2611", "label": "One full limit reset (November 2026)", "resets_total": 1, "resets_left": 0,
    "starts_at": "2026-11-10T21:30:00+00:00", "ends_at": "2026-12-10T22:00:00+00:00", "clears": ["seven_day", "seven_day_overage_included"],
    "paused": false, "usable_now": false, "use_requires_limit": false, "percent_used": {"seven_day": 100}, "blocking": [], "arm": null,
    "type": "weekly", "unavailable_reason": "unavailable", "gives_back_weekly": false},
   {"id": "launch-2610-fable", "label": "New model launch: one Fable reset", "resets_total": 1, "resets_left": 1,
    "starts_at": "2026-11-09T18:00:00+00:00", "ends_at": "2027-03-09T07:59:00+00:00", "clears": ["seven_day_overage_included"],
    "paused": false, "usable_now": true, "use_requires_limit": false, "blocking": [], "arm": null,
    "type": "full", "unavailable_reason": null, "gives_back_weekly": true}
  ],
  "next_grant_id": "launch-2610-fable", "weekly_resets_at": "2026-12-10T12:00:00+00:00", "cooldown_until": null, "paused_held": false
 },
 "limits": [
  {"kind": "weekly_all", "group": "weekly", "percent": 100, "severity": "critical", "resets_at": "2026-12-10T12:00:00.105988+00:00", "scope": null, "is_active": true, "percent_precise": 100.0},
  {"kind": "weekly_scoped", "group": "weekly", "percent": 52, "resets_at": "2026-12-10T12:00:00.106146+00:00", "scope": {"model": {"id": null, "display_name": "Fable"}, "surface": null}, "is_active": false, "percent_precise": 51.9}
 ],
 "weekly_scoped_shares": [{"limit_index": 1, "used_percent_of_weekly": 26, "allowance_percent_of_weekly": 50}]
}`

func TestParseStatus(t *testing.T) {
	st, err := parseStatus([]byte(statusFixture), t0)
	if err != nil {
		t.Fatal(err)
	}
	if !st.Eligible || !st.AtLimit || !st.exhausted("seven_day") || st.NextGrantID != "launch-2610-fable" || len(st.Grants) != 2 {
		t.Fatalf("status: %+v", st)
	}
	full, fab := st.Grants[0], st.Grants[1]
	if full.ResetsLeft != 0 || full.UsableNow || KindOf(full) != kindWeekly || !full.EndsAt.Equal(time.Date(2026, 12, 10, 22, 0, 0, 0, time.UTC)) {
		t.Fatalf("full grant: %+v", full)
	}
	if !fab.GivesBackWeekly || KindOf(fab) != kindFable || !fab.UsableNow || fab.UseRequiresLimit {
		t.Fatalf("fable grant: %+v", fab)
	}
	if st.Weekly == nil || st.Weekly.Utilization != 1 || st.Fable == nil || st.Fable.Utilization < 0.518 || st.Fable.Utilization > 0.52 {
		t.Fatalf("limits: %+v %+v", st.Weekly, st.Fable)
	}
	if st.FableShare != 0.26 {
		t.Fatalf("fable share: %v", st.FableShare)
	}
	if st.FiveHour != nil {
		t.Fatal("no session limit means no 5-hour window")
	}
}

func TestParseStatusRefusesMalformed(t *testing.T) {
	bad := map[string]string{
		"not json":       `{`,
		"no block":       `{"limits": []}`,
		"no eligible":    `{"cedar_ember": {"grants": []}}`,
		"bad id":         `{"cedar_ember": {"eligible": true, "grants": [{"id": "BAD ID", "resets_total": 1, "resets_left": 1}]}}`,
		"duplicate":      `{"cedar_ember": {"eligible": true, "grants": [{"id": "a", "resets_total": 1, "resets_left": 1}, {"id": "a", "resets_total": 1, "resets_left": 1}]}}`,
		"left over":      `{"cedar_ember": {"eligible": true, "grants": [{"id": "a", "resets_total": 1, "resets_left": 2}]}}`,
		"bad time":       `{"cedar_ember": {"eligible": true, "grants": [{"id": "a", "resets_total": 1, "resets_left": 1, "ends_at": "tomorrow"}]}}`,
		"bad cooldown":   `{"cedar_ember": {"eligible": true, "cooldown_until": 5}}`,
		"missing totals": `{"cedar_ember": {"eligible": true, "grants": [{"id": "a"}]}}`,
	}
	for name, body := range bad {
		if _, err := parseStatus([]byte(body), t0); err == nil {
			t.Errorf("%s: want an error", name)
		}
	}
}

// Missing usability flags take the refusing side.
func TestParseStatusRefusingDefaults(t *testing.T) {
	st, err := parseStatus([]byte(`{"cedar_ember": {"eligible": true, "next_grant_id": "gone", "grants": [{"id": "a", "label": "x\u0007y", "resets_total": 1, "resets_left": 1}]}}`), t0)
	if err != nil {
		t.Fatal(err)
	}
	g := st.Grants[0]
	if g.UsableNow || !g.UseRequiresLimit || st.NextGrantID != "" || strings.ContainsRune(g.Label, 7) {
		t.Fatalf("defaults: %+v next %q", g, st.NextGrantID)
	}
}
