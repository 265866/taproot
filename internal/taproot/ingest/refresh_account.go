package ingest

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"
)

// RefreshAccount polls one Claude or Codex account's usage endpoint now and
// stores what it reports, as POST /quota/refresh does, without that route's
// 30-second limit. It counts as the account's latest manual refresh. The
// resets module calls it after a redeem, so the refilled quota shows at once.
func (i *Ingest) RefreshAccount(ctx context.Context, authIndex string) error {
	a := i.findAuth(authIndex)
	if a == nil {
		return errors.New("no credential has that auth index")
	}
	provider := strings.ToLower(strings.TrimSpace(a.Provider))
	if provider != "claude" && provider != "codex" {
		return fmt.Errorf("quota refresh does not support provider %q", provider)
	}
	i.refreshMu.Lock()
	i.lastRefresh[authIndex] = i.now()
	i.refreshMu.Unlock()
	obs, err := i.pollAccount(ctx, a, provider)
	if err != nil {
		return fmt.Errorf("usage read: %w", err)
	}
	for k := range obs {
		obs[k].AuthIndex = authIndex
		obs[k].Source = sourceRefresh
	}
	latest, err := i.latestObservations(ctx, authIndex)
	if err != nil {
		return err
	}
	i.enqueueObservations(withoutRoundedClaudeLimits(obs, latest))
	return i.flush(ctx)
}

// ClientRequestModels counts the client requests that started in [from, to)
// per provider and model. Requests whose model is unknown are under "".
func (i *Ingest) ClientRequestModels(ctx context.Context, from, to time.Time) (map[string]map[string]int64, error) {
	out := map[string]map[string]int64{}
	rows, err := i.db.QueryContext(ctx, `SELECT provider, model, COUNT(*) FROM client_requests WHERE ts >= ? AND ts < ? GROUP BY provider, model`, ms(from), ms(to))
	if err != nil {
		return nil, fmt.Errorf("count client request models: %w", err)
	}
	defer closeRows(rows)
	for rows.Next() {
		var (
			provider, model string
			n               int64
		)
		if err := rows.Scan(&provider, &model, &n); err != nil {
			return nil, fmt.Errorf("count client request models: %w", err)
		}
		if out[provider] == nil {
			out[provider] = map[string]int64{}
		}
		out[provider][model] += n
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("count client request models: %w", err)
	}
	return out, nil
}
