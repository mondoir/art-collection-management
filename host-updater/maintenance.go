package main

import (
	_ "embed"
	"errors"
	"regexp"
	"strconv"
	"strings"
)

// The migration ledger and actual table must agree. Older releases require
// the existing offline, drained-operator workflow in lieu of an online lease.
const barrierCheck = `SELECT CASE
 WHEN registered AND installed THEN 'supported'
 WHEN NOT registered AND NOT installed THEN 'legacy'
 ELSE 'inconsistent' END FROM (SELECT
 EXISTS(SELECT 1 FROM _mondoir_migrations WHERE filename='0014_collection_maintenance.sql') registered,
 to_regclass('public.collection_maintenance') IS NOT NULL installed) v`

//go:embed maintenance.sql
var maintenanceSQL string

// The owner is a private, random project identity, validated again during recovery.
var operationID = regexp.MustCompile(`^mcm[a-f0-9]{24}$`)

func (t *transaction) maintenance(db string, acquire bool) error {
	if !operationID.MatchString(t.Target) {
		return errors.New("invalid maintenance identity")
	}
	protocol, err := sql(db, barrierCheck)
	if err != nil {
		return err
	}
	if protocol == "legacy" {
		return nil
	}
	if protocol != "supported" {
		return errors.New("inconsistent maintenance schema")
	}
	var output limitedOutput
	err = stream(strings.NewReader(maintenanceSQL), &output, "exec", "-i", db, "psql", "-XAtq", "--single-transaction", "-v", "ON_ERROR_STOP=1", "-v", "lease="+t.Target, "-v", "acquire="+strconv.FormatBool(acquire), "-U", dbUser, "-d", database, "-f", "-")
	result := strings.TrimSpace(output.buffer.String())
	if err != nil {
		return err
	}
	if acquire && result != "held" || !acquire && result != "idle" {
		return errors.New("collection busy or pending maintenance recovery")
	}
	return nil
}
