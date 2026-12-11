package claude

// HasSetupTokenFlag reads under the same lock as StoreMetadataString.
// Concurrent requests share the credential's metadata map.
func HasSetupTokenFlag(metadata *map[string]any) bool {
	claudeDevicePoolMu.Lock()
	defer claudeDevicePoolMu.Unlock()
	for _, key := range []string{"skip_account_profile", "is_setup_token", "setup_token"} {
		if enabled, _ := (*metadata)[key].(bool); enabled {
			return true
		}
	}
	return false
}
