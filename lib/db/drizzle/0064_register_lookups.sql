-- The overview reads the latest valuation and condition report of every work.
CREATE INDEX IF NOT EXISTS valuations_latest_idx ON valuations (artwork_id, valuation_date DESC, id DESC);
CREATE INDEX IF NOT EXISTS condition_reports_latest_idx ON condition_reports (artwork_id, inspection_date DESC, id DESC);
