package alerts

import (
	"fmt"
	"time"
)

// ResetOutcome is what happened to a reset the resets module chose to use.
type ResetOutcome string

const (
	// ResetWouldUse is a dry run: the reset would have been used.
	ResetWouldUse ResetOutcome = "would_use"
	ResetUsed     ResetOutcome = "used"
	// ResetRefused means Anthropic answered and spent nothing.
	ResetRefused ResetOutcome = "refused"
	// ResetUnknown means no answer settled the claim after every retry.
	ResetUnknown ResetOutcome = "unknown"
	// ResetFailed means the claim was never sent.
	ResetFailed ResetOutcome = "failed"
	// ResetChoiceExpired means a reset set to "use when out" with an end time
	// reached that time unused.
	ResetChoiceExpired ResetOutcome = "choice_expired"
)

// ResetNotice is one event of the resets module.
type ResetNotice struct {
	Outcome ResetOutcome
	// Trigger is "auto", "backstop", or "manual".
	Trigger      string
	AccountLabel string
	GrantLabel   string
	// Why says in one sentence why this reset was chosen, or what Anthropic
	// answered.
	Why string
	// Refill is how much of a week the reset gives back, 0..1, or negative
	// when unknown.
	Refill float64
	// WeekResetsAt is when the account's week resets anyway, or zero.
	WeekResetsAt time.Time
	Key          string
	At           time.Time
}

// Reset queues one message for a reset the resets module used, would have
// used, or failed to use. While alerts are off it queues nothing.
func (s *Service) Reset(n ResetNotice) {
	if !s.Active() {
		return
	}
	s.sender.Enqueue(resetMessage(n))
}

func resetMessage(n ResetNotice) Message {
	account := safeLabel(n.AccountLabel)
	grant := safeLabel(n.GrantLabel)
	why := safeText(n.Why, 600)
	how := "Taproot"
	switch n.Trigger {
	case "backstop":
		how = "Before it expired, taproot"
	case "manual":
		how = "From the dashboard, taproot"
	}
	var title, desc string
	severity := SeverityInfo
	switch n.Outcome {
	case ResetWouldUse:
		title = "Dry run: taproot would use a Claude reset"
		desc = fmt.Sprintf("Taproot would have used **%s** on **%s** now. Nothing was spent, because resets are in dry-run mode. %s", grant, account, why)
	case ResetUsed:
		title = "Taproot used a Claude reset"
		desc = fmt.Sprintf("%s used **%s** on **%s**. %s", how, grant, account, why)
		severity = SeverityRecovered
	case ResetRefused:
		title = "Anthropic refused a Claude reset"
		desc = fmt.Sprintf("Taproot tried to use **%s** on **%s**, and Anthropic spent nothing. %s", grant, account, why)
		severity = SeverityWarning
	case ResetUnknown:
		title = "A Claude reset may have been used"
		desc = fmt.Sprintf("Taproot sent **%s** for **%s**, and no answer confirmed whether it was spent. Taproot won't use another reset for 6 hours. Check the account on the Resets page. %s", grant, account, why)
		severity = SeverityCritical
	case ResetChoiceExpired:
		title = "A Claude reset was not needed"
		desc = fmt.Sprintf("**%s** on **%s** was set to be used when every account runs out, until a time that has now passed. It wasn't needed, so it's back on hold.", grant, account)
	default:
		title = "Taproot couldn't use a Claude reset"
		desc = fmt.Sprintf("Taproot chose **%s** on **%s** but couldn't send the claim. %s", grant, account, why)
		severity = SeverityWarning
	}
	fields := []Field{{Name: "Account", Value: account}, {Name: "Reset", Value: grant}}
	if n.Refill >= 0 && n.Outcome != ResetChoiceExpired {
		fields = append(fields, Field{Name: "Refill", Value: fmt.Sprintf("about %d%% of a week", int(n.Refill*100+0.5))})
	}
	if !n.WeekResetsAt.IsZero() {
		fields = append(fields, Field{Name: "Week resets anyway", Value: discordTime(n.WeekResetsAt)})
	}
	return Message{Key: n.Key, Severity: severity, At: n.At, Title: title, Description: desc, Fields: fields}
}
