# Troubleshooting

Start with the server log (`docker compose logs app`) and `docker compose ps`. Before sharing a log or a screenshot, remove addresses, names, keys and collection data.

| What you see | What to check |
| --- | --- |
| The application does not start | The log names a missing or malformed setting. Compare your settings file with the [installation steps](README.md). Do not replace an existing `SESSION_SECRET`: sessions and settings sealed with it stop working. |
| The first administrator cannot be created | The setup token in the server settings must be typed exactly. Setup opens only on an empty installation. |
| Nobody can sign in as administrator | Follow [administrator recovery](USER-GUIDE.md#offline-administrator-recovery). Do not edit the database by hand or try to reopen setup. |
| Sign-in is refused from one network | A network restriction is in force. An administrator on an allowed network can change it, or follow operator recovery. |
| Recovery or alert messages do not arrive | Send the test message on the Email page and read its answer. Check the sender address, the provider's limits and the spam folder. |
| A backup cannot be opened | It needs the passphrase it was made with. Left blank, the server's recovery key is tried. A lost passphrase cannot be recovered. |
| A restore was interrupted, or the page lost its answer | Do not start a second one. Open System, then Restore, and read the recorded result. |
| An import stopped part way | Open the import on the Migrations page. It shows what was committed and offers to finish or roll back. |
| Upload or restore is refused for size | Read the limit in the message and [system requirements](SYSTEM-REQUIREMENTS.md). Check free disk space. A reverse proxy in front may have its own smaller limit. |
| An upgrade failed | The host tool returns to the earlier version. Keep its files and follow [operator recovery](OPERATOR-RECOVERY.md). |

The guidebook inside the application covers daily work. To report a problem, use the issue forms. Report security problems privately, as described in [SECURITY.md](SECURITY.md).
