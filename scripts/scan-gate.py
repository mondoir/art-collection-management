#!/usr/bin/env python3
"""Judge one Trivy JSON report. Usage: scan-gate.py <name> <report> <exceptions> [image|files]

Every severity is printed. High, Critical and unrated findings fail, fixed
upstream or not, unless the owner accepted that one finding until a date.
"""
import collections
import datetime
import json
import sys

FIELDS = {"id", "package", "reason", "approvedBy", "expires"}
LONGEST = datetime.timedelta(days=90)


def exceptions(path, today):
    entries = json.load(open(path))
    accepted = set()
    for entry in entries:
        if set(entry) != FIELDS or not all(isinstance(v, str) and v.strip() for v in entry.values()):
            sys.exit(f"SCAN exception needs exactly {sorted(FIELDS)}: {entry}")
        until = datetime.date.fromisoformat(entry["expires"])
        if not today <= until <= today + LONGEST:
            sys.exit(f"SCAN exception for {entry['id']} is expired or longer than {LONGEST.days} days")
        accepted.add((entry["id"], entry["package"]))
    return accepted


def main(name, report, allowed, kind="image"):
    data = json.load(open(report))
    system = data.get("Metadata", {}).get("OS")
    # An empty report means nothing was assessed, not that nothing was found.
    if not data.get("Results") or (kind == "image" and not system):
        sys.exit(f"SCAN {name}: no operating system or result, so nothing was assessed")
    accepted = exceptions(allowed, datetime.date.today())
    found = [v for result in data["Results"] for v in result.get("Vulnerabilities") or []]
    print(f"SCAN {name}: {len(data['Results'])} targets,",
          dict(collections.Counter(v["Severity"] for v in found)) or "no known vulnerabilities")
    blocked = 0
    for v in sorted(found, key=lambda v: (v["Severity"], v["VulnerabilityID"])):
        excused = (v["VulnerabilityID"], v["PkgName"]) in accepted
        serious = v["Severity"] not in ("LOW", "MEDIUM")
        blocked += serious and not excused
        print("  ", v["Severity"], v["VulnerabilityID"], v["PkgName"], v.get("InstalledVersion", ""),
              "fixed in " + v["FixedVersion"] if v.get("FixedVersion") else "no fix",
              "(accepted exception)" if excused else "")
    if blocked:
        sys.exit(f"SCAN {name}: {blocked} finding(s) block this build")


if __name__ == "__main__":
    main(*sys.argv[1:])
