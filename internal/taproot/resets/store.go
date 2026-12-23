package resets

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"

	"github.com/265866/taproot/internal/taproot/store"
	log "github.com/sirupsen/logrus"
)

func init() {
	store.Register(store.Schema{Module: "resets", SQL: `CREATE TABLE IF NOT EXISTS reset_settings (
	id INTEGER PRIMARY KEY CHECK (id = 1),
	mode TEXT NOT NULL,
	backstop INTEGER NOT NULL,
	margin_minutes INTEGER NOT NULL,
	lead_minutes INTEGER NOT NULL,
	min_refill REAL NOT NULL,
	daily_cap INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS reset_choices (
	auth_index TEXT NOT NULL,
	grant_id TEXT NOT NULL,
	mode TEXT NOT NULL,
	until INTEGER,
	expired_notified INTEGER NOT NULL DEFAULT 0,
	updated_at INTEGER NOT NULL,
	PRIMARY KEY (auth_index, grant_id)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS reset_claims (
	id INTEGER PRIMARY KEY,
	request_id TEXT NOT NULL UNIQUE,
	auth_index TEXT NOT NULL,
	account_label TEXT NOT NULL DEFAULT '',
	grant_id TEXT NOT NULL,
	grant_label TEXT NOT NULL DEFAULT '',
	trigger TEXT NOT NULL,
	by_default INTEGER NOT NULL DEFAULT 0,
	dry_run INTEGER NOT NULL DEFAULT 0,
	state TEXT NOT NULL,
	result TEXT NOT NULL DEFAULT '',
	reason TEXT NOT NULL DEFAULT '',
	attempts INTEGER NOT NULL DEFAULT 0,
	refill REAL,
	detail TEXT NOT NULL DEFAULT '',
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS reset_claims_created ON reset_claims(created_at);`})
}

// Claim states. A claim is written as pending before it is sent, so a crash
// mid-send leaves a row that the next start retries with the same request ID.
const (
	claimPending   = "pending"
	claimUnknown   = "unknown"
	claimSettled   = "settled"
	claimAbandoned = "abandoned"
	// claimSimulated is a 0.10 dry run's record; no new row has it.
	claimSimulated = "simulated"
	claimFailed    = "failed"
)

// claimRecord is one row of reset_claims.
type claimRecord struct {
	ID           int64
	RequestID    string
	AuthIndex    string
	AccountLabel string
	GrantID      string
	GrantLabel   string
	Trigger      string
	ByDefault    bool
	DryRun       bool
	State        string
	Result       string
	Reason       string
	Attempts     int
	Refill       float64 // negative when unknown
	Detail       string
	CreatedAt    time.Time
	UpdatedAt    time.Time
}

func ms(t time.Time) int64 { return t.UnixMilli() }

func fromMs(v int64) time.Time { return time.UnixMilli(v).UTC() }

type repo struct{ db *sql.DB }

func (r repo) loadSettings(ctx context.Context) (Settings, error) {
	s := DefaultSettings()
	var backstop, margin, lead int64
	err := r.db.QueryRowContext(ctx, `SELECT mode, backstop, margin_minutes, lead_minutes, min_refill FROM reset_settings WHERE id = 1`).
		Scan(&s.Mode, &backstop, &margin, &lead, &s.MinRefill)
	if errors.Is(err, sql.ErrNoRows) {
		return DefaultSettings(), nil
	}
	if err != nil {
		return s, fmt.Errorf("load reset settings: %w", err)
	}
	s.Backstop = backstop != 0
	s.Margin = time.Duration(margin) * time.Minute
	s.Lead = time.Duration(lead) * time.Minute
	switch s.Mode {
	case ModeOff, ModeLive:
	case "dry_run":
		// 0.10 had a dry run, its default; it is gone, and live took its place.
		s.Mode = ModeLive
	default:
		log.WithField("mode", s.Mode).Warn("taproot resets: unknown stored mode; automatic use stays off")
		s.Mode = ModeOff
	}
	return s, nil
}

func (r repo) saveSettings(ctx context.Context, s Settings, now time.Time) error {
	backstop := 0
	if s.Backstop {
		backstop = 1
	}
	// daily_cap is a setting 0.14 had. Its column needs a value, and a server
	// rolled back to 0.14 reads it.
	_, err := r.db.ExecContext(ctx, `INSERT INTO reset_settings (id, mode, backstop, margin_minutes, lead_minutes, min_refill, daily_cap, updated_at)
		VALUES (1, ?, ?, ?, ?, ?, 1, ?)
		ON CONFLICT(id) DO UPDATE SET mode = excluded.mode, backstop = excluded.backstop, margin_minutes = excluded.margin_minutes,
			lead_minutes = excluded.lead_minutes, min_refill = excluded.min_refill, updated_at = excluded.updated_at`,
		s.Mode, backstop, int64(s.Margin/time.Minute), int64(s.Lead/time.Minute), s.MinRefill, ms(now))
	if err != nil {
		return fmt.Errorf("save reset settings: %w", err)
	}
	return nil
}

// storedChoice is an explicit choice and whether its expiry was announced.
type storedChoice struct {
	Choice
	AuthIndex       string
	GrantID         string
	ExpiredNotified bool
}

func (r repo) loadChoices(ctx context.Context) ([]storedChoice, error) {
	rows, err := r.db.QueryContext(ctx, `SELECT auth_index, grant_id, mode, until, expired_notified FROM reset_choices`)
	if err != nil {
		return nil, fmt.Errorf("load reset choices: %w", err)
	}
	defer closeRows(rows)
	var out []storedChoice
	for rows.Next() {
		var (
			c        storedChoice
			until    sql.NullInt64
			notified int64
		)
		if errScan := rows.Scan(&c.AuthIndex, &c.GrantID, &c.Mode, &until, &notified); errScan != nil {
			return nil, fmt.Errorf("load reset choices: %w", errScan)
		}
		if c.Mode != ChoiceHold && c.Mode != ChoiceUseWhenOut {
			continue
		}
		if until.Valid {
			c.Until = fromMs(until.Int64)
		}
		c.ExpiredNotified = notified != 0
		out = append(out, c)
	}
	if errRows := rows.Err(); errRows != nil {
		return nil, fmt.Errorf("load reset choices: %w", errRows)
	}
	return out, nil
}

func (r repo) saveChoice(ctx context.Context, authIndex, grantID string, c Choice, now time.Time) error {
	var until any
	if !c.Until.IsZero() {
		until = ms(c.Until)
	}
	_, err := r.db.ExecContext(ctx, `INSERT INTO reset_choices (auth_index, grant_id, mode, until, expired_notified, updated_at) VALUES (?, ?, ?, ?, 0, ?)
		ON CONFLICT(auth_index, grant_id) DO UPDATE SET mode = excluded.mode, until = excluded.until, expired_notified = 0, updated_at = excluded.updated_at`,
		authIndex, grantID, c.Mode, until, ms(now))
	if err != nil {
		return fmt.Errorf("save reset choice: %w", err)
	}
	return nil
}

func (r repo) deleteChoice(ctx context.Context, authIndex, grantID string) error {
	if _, err := r.db.ExecContext(ctx, `DELETE FROM reset_choices WHERE auth_index = ? AND grant_id = ?`, authIndex, grantID); err != nil {
		return fmt.Errorf("delete reset choice: %w", err)
	}
	return nil
}

// markChoiceExpired marks the choice that ended at until, and not one the
// user saved since.
func (r repo) markChoiceExpired(ctx context.Context, authIndex, grantID string, until time.Time) error {
	if _, err := r.db.ExecContext(ctx, `UPDATE reset_choices SET expired_notified = 1 WHERE auth_index = ? AND grant_id = ? AND until = ?`, authIndex, grantID, ms(until)); err != nil {
		return fmt.Errorf("mark reset choice expired: %w", err)
	}
	return nil
}

func nullableRefill(v float64) any {
	if v < 0 {
		return nil
	}
	return v
}

func boolInt(b bool) int {
	if b {
		return 1
	}
	return 0
}

// insertClaim writes a claim before it is sent and returns its row ID.
func (r repo) insertClaim(ctx context.Context, c claimRecord) (int64, error) {
	res, err := r.db.ExecContext(ctx, `INSERT INTO reset_claims (request_id, auth_index, account_label, grant_id, grant_label, trigger, by_default, dry_run, state, result, reason, attempts, refill, detail, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		c.RequestID, c.AuthIndex, c.AccountLabel, c.GrantID, c.GrantLabel, c.Trigger, boolInt(c.ByDefault), boolInt(c.DryRun), c.State, c.Result, c.Reason, c.Attempts,
		nullableRefill(c.Refill), c.Detail, ms(c.CreatedAt), ms(c.UpdatedAt))
	if err != nil {
		return 0, fmt.Errorf("record reset claim: %w", err)
	}
	return res.LastInsertId()
}

func (r repo) updateClaim(ctx context.Context, c claimRecord) error {
	_, err := r.db.ExecContext(ctx, `UPDATE reset_claims SET state = ?, result = ?, reason = ?, attempts = ?, detail = ?, updated_at = ? WHERE id = ?`,
		c.State, c.Result, c.Reason, c.Attempts, c.Detail, ms(c.UpdatedAt), c.ID)
	if err != nil {
		return fmt.Errorf("update reset claim: %w", err)
	}
	return nil
}

const claimColumns = `id, request_id, auth_index, account_label, grant_id, grant_label, trigger, by_default, dry_run, state, result, reason, attempts, refill, detail, created_at, updated_at`

func scanClaims(rows *sql.Rows) ([]claimRecord, error) {
	defer closeRows(rows)
	var out []claimRecord
	for rows.Next() {
		var (
			c                    claimRecord
			byDefault, dryRun    int64
			refill               sql.NullFloat64
			createdAt, updatedAt int64
		)
		if errScan := rows.Scan(&c.ID, &c.RequestID, &c.AuthIndex, &c.AccountLabel, &c.GrantID, &c.GrantLabel, &c.Trigger, &byDefault, &dryRun,
			&c.State, &c.Result, &c.Reason, &c.Attempts, &refill, &c.Detail, &createdAt, &updatedAt); errScan != nil {
			return nil, fmt.Errorf("read reset claims: %w", errScan)
		}
		c.ByDefault, c.DryRun = byDefault != 0, dryRun != 0
		c.Refill = -1
		if refill.Valid {
			c.Refill = refill.Float64
		}
		c.CreatedAt, c.UpdatedAt = fromMs(createdAt), fromMs(updatedAt)
		out = append(out, c)
	}
	if errRows := rows.Err(); errRows != nil {
		return nil, fmt.Errorf("read reset claims: %w", errRows)
	}
	return out, nil
}

// claimsSince returns the claims created at or after since, oldest first.
func (r repo) claimsSince(ctx context.Context, since time.Time) ([]claimRecord, error) {
	rows, err := r.db.QueryContext(ctx, `SELECT `+claimColumns+` FROM reset_claims WHERE created_at >= ? ORDER BY created_at, id`, ms(since))
	if err != nil {
		return nil, fmt.Errorf("read reset claims: %w", err)
	}
	return scanClaims(rows)
}

// unsettledClaims returns every claim still pending or unknown, whatever its age.
func (r repo) unsettledClaims(ctx context.Context) ([]claimRecord, error) {
	rows, err := r.db.QueryContext(ctx, `SELECT `+claimColumns+` FROM reset_claims WHERE state IN (?, ?) ORDER BY created_at, id`, claimPending, claimUnknown)
	if err != nil {
		return nil, fmt.Errorf("read reset claims: %w", err)
	}
	return scanClaims(rows)
}

func (r repo) claimByID(ctx context.Context, id int64) (*claimRecord, error) {
	rows, err := r.db.QueryContext(ctx, `SELECT `+claimColumns+` FROM reset_claims WHERE id = ?`, id)
	if err != nil {
		return nil, fmt.Errorf("read reset claim: %w", err)
	}
	list, err := scanClaims(rows)
	if err != nil || len(list) == 0 {
		return nil, err
	}
	return &list[0], nil
}

func (r repo) claimByRequestID(ctx context.Context, requestID string) (*claimRecord, error) {
	rows, err := r.db.QueryContext(ctx, `SELECT `+claimColumns+` FROM reset_claims WHERE request_id = ?`, requestID)
	if err != nil {
		return nil, fmt.Errorf("read reset claim: %w", err)
	}
	list, err := scanClaims(rows)
	if err != nil || len(list) == 0 {
		return nil, err
	}
	return &list[0], nil
}

// recentClaims returns the newest claims, newest first.
func (r repo) recentClaims(ctx context.Context, limit int) ([]claimRecord, error) {
	rows, err := r.db.QueryContext(ctx, `SELECT `+claimColumns+` FROM reset_claims ORDER BY created_at DESC, id DESC LIMIT ?`, limit)
	if err != nil {
		return nil, fmt.Errorf("read reset claims: %w", err)
	}
	return scanClaims(rows)
}

func closeRows(rows *sql.Rows) {
	if errClose := rows.Close(); errClose != nil {
		log.WithError(errClose).Debug("taproot resets: close rows")
	}
}
