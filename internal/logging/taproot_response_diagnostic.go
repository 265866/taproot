package logging

// IsResponseDiagnostic reports whether err is a log-only local failure, such
// as a read, dial, or stream error, that the middleware passes along with the
// upstream error responses. Upstream's own logger renders these in the
// RESPONSE section instead of as API error responses, and taproot's request
// log does the same.
func IsResponseDiagnostic(err error) bool {
	_, ok := err.(responseDiagnostic)
	return ok
}
