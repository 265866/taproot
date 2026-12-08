package logging

import "github.com/265866/taproot/internal/interfaces"

// SplitResponseDiagnostics exposes upstream's split of the error list the
// middleware passes to a request logger: the upstream error responses, and
// the log-only local failures (read, dial, and stream errors) that upstream's
// logger writes as Error: lines in the RESPONSE section. Taproot's request log
// renders them the same way.
func SplitResponseDiagnostics(entries []*interfaces.ErrorMessage) ([]*interfaces.ErrorMessage, []string) {
	return splitResponseDiagnostics(entries)
}
