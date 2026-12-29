# What leaves your server

Your collection, images, documents, accounts and audit history are stored on your own server. The application needs no account with Mondoir, sends no telemetry and works with no internet connection.

## Connections the application can make

| When | To | What is sent | Turned on by |
| --- | --- | --- | --- |
| Off-site backup copies and their test | The S3-compatible address you enter | Encrypted backup archives and your storage credentials | Administrator, off by default |
| Invitations, password messages and the mail test | The mail server you enter | The message and recipient address | Administrator, off by default |
| **Check for Updates** | `api.github.com` | The request itself, with the product name, and your GitHub token if you set `MONDOIR_GITHUB_TOKEN` | Only when a Super Admin clicks the button |
| **Check for Updates** | `registry.npmjs.org` | The names of a few core packages, with the installed application version | The same click |

There is no scheduled or automatic update check. GitHub, npm, your mail provider and your storage provider see the address your server connects from and apply their own terms.

## Outside the application

Installation and upgrades download container images and packages from Docker Hub, the Alpine and npm registries and GitHub. The host updater contacts GitHub only when the operator runs it. An upgrade can be prepared and verified on a machine without a connection once the files are present.

Browsers that use the application load its code, fonts and images from your server. Links to outside websites open only when someone follows them.
