# Install, stop, update and remove

This covers an installation built from source, the only route available today. No container image or signed release has been published. Run every command in the installation folder.

| Task | Command |
| --- | --- |
| Install or start | `bash ./install.sh` (Windows: `install.ps1`). Safe to repeat; `.env` and data are kept |
| State and logs | `docker compose ps`, `docker compose logs collection-manager` |
| Stop, keeping data | `docker compose stop` |
| Start again | `docker compose start` |

## Update from source

1. Create a backup, download it and check that you have the [recovery key](USER-GUIDE.md#backup-recovery-key).
2. Note the current commit: `git rev-parse HEAD`.
3. Fetch and check out the new reviewed commit, then run `bash ./install.sh`.

On Linux, the [host updater](HOST-UPDATER.md) will do this for signed releases, with a checked recovery point and automatic rollback. It needs an installation that is already trusted; see [release controls](RELEASE-SAFETY.md). Upgrading from a published release on a real server has not been independently checked.

## Go back

Database changes only go forward. An older version does not run on a newer database. To go back, install the older commit as a **new** installation in another folder and [restore](OPERATOR-RECOVERY.md) the backup made before the update. Records entered after that backup are not in it. Keep the newer installation until you have checked the restored one.

## Remove

`docker compose down` removes the containers and keeps the database and files in Docker volumes.

**This deletes the collection on this server and cannot be undone.** Only after a verified backup exists elsewhere and you no longer need the data: `docker compose down --volumes`, then delete the folder including `.env`.
