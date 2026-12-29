# Deployment and privacy

[Docker Compose](docker-compose.yml) runs the web application and PostgreSQL on one host. The application is the only service that needs a published port.

```text
Local browser or HTTPS reverse proxy
  -> loopback port (default 8080)
     -> collection-manager: React assets and Express API
        -> private Docker network -> PostgreSQL 16 -> pgdata
        -> /app/data -> app_data (media, documents and local backups)
```

## Access boundaries

The browser displays forms and reports. The API checks sessions, roles and permissions. It handles public access separately from authenticated collection routes. Check display permissions before making records available outside the team. Exported spreadsheets and downloaded reports no longer have server access controls.

The application container runs without Linux capabilities, with a read-only root filesystem. Keep the loopback binding. For remote access, terminate TLS at a trusted proxy, restrict direct access and match the trusted hop count to the actual network. Do not expose PostgreSQL or mount the Docker socket into the application.

## Storage and recovery

PostgreSQL holds collection records, audit events and migration history. The API applies versioned SQL at startup. The two named volumes belong to the Compose project. A new folder name can select different volumes. An apparently empty installation is a reason to stop and check the project identity, not to repeat setup.

Treat host access, `.env`, setup output and backups as confidential. Local backups share the host's failure domain. Keep separately protected copies and test [recovery](OPERATOR-RECOVERY.md). Verification checks integrity; it does not prove that administrators can regain access. Destination credentials remain local. Confirm access, record counts, media and protected history after a rehearsal.

## Network use

Image builds contact package and image registries. An update check sends a request to GitHub, which can see the server's network address. Optional remote storage sends copies to the provider the operator selects. Keep it disabled unless retention, encryption, region and restore behaviour have been checked. A simulated provider test is not a provider certification.

The [Linux host verifier](HOST-UPDATER.md) runs outside the application. A request from a Super Admin cannot replace host trust or operator approval. The verifier must verify release identity and recovery state before applying an upgrade.
