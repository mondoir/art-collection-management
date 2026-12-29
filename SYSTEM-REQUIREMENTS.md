# System requirements

Measured on the source of version 1.0.80. Last measured on 27 December 2026.

These figures are for the **whole server**: operating system, Docker, PostgreSQL and the application together.

| | Smallest tested server | Recommended |
| --- | --- | --- |
| Processor | 2 vCPU, x86-64 | 4 vCPU, x86-64 |
| Memory | 4 GB | 8 GB |
| Of that memory, for the application container | 2 GiB | 4 GiB |
| Disk | 40 GB | 80 GB, SSD. More for a [larger collection](#disk-space) |
| Operating system | Ubuntu 24.04 LTS | Ubuntu 24.04 LTS |
| Docker | Engine 29.10.2, Compose 5.8.1 | A Docker version that still receives security updates |

Both servers were installed, used by ten simulated people, backed up, restored and upgraded in an automated test. That is not a capacity guarantee for a real team. [What was measured](#what-was-measured) has the results. Nothing smaller was tested, so it is not listed as supported.

The product is free. It needs no license key, no activation and no registration.

## Before you install

- **A backup needs disk space.** One backup holds all records, images and PDFs, so each needs about as much space as your files. The server keeps several. See [disk space](#disk-space).
- **macOS and Windows are not fully tested.** See [operating systems](#operating-systems).
- **The updater works on Linux only.** See [host updates](HOST-UPDATER.md).

## The server

### Memory is counted three times

| What | Size | Note |
| --- | --- | --- |
| Whole server | 4 GB tested, 8 GB recommended | Everything below runs inside it. |
| Application container | 2 GiB, 4 GiB preferred | A limit, not a reservation. In the tests the containers used at most 567 MiB during ordinary use, recovery and upgrade on a whole server. [Large restores](#memory-under-large-restores) can fill the limit. |
| PostgreSQL container | No limit set | Included in the figures for the whole server. |
| Docker Desktop virtual machine (macOS, Windows) | Not measured | Give it at least the memory of the smallest tested server. The computer needs more than that for itself. |

Compose sets no memory limit by default. To set one, save this as `docker-compose.override.yml` beside `docker-compose.yml` and run `./install.sh` again:

```yaml
services:
  collection-manager:
    mem_limit: 2g
```

The refusal at 1 GiB with 120 MiB of files was measured with the legacy format, not the current streaming format. The old 256 MiB archive limit applies only to legacy backups. Files stream in blocks. Verification and restore need memory for the file index and expanded records together. A high file count can require more memory even with small files. The host updater does not read this file. [Record the limit](OPERATOR-RECOVERY.md#memory) before an upgrade and it is kept.

### Operating systems

| System | State |
| --- | --- |
| Ubuntu 24.04 LTS, x86-64 | Tested with real containers: installation, use, backup, restore, upgrade. |
| Other Linux, x86-64 | Not tested. Should work where Docker Engine with Compose v2 is supported. |
| Linux, ARM64 | Not tested. |
| macOS 15, Apple silicon | The installer and the wizard were tested with a stand-in for Docker. The containers were not run. |
| Windows Server 2025, x86-64 | The same as macOS. Windows 10 and 11 were not tested. |

On macOS and Windows you need Docker Desktop. Check [its own requirements](https://docs.docker.com/desktop/) and license terms.

### Docker

Required: Docker with Compose v2 or later. The installer stops with a message if either is missing. Measured with Docker Engine 29.10.2 and Compose 5.8.1. Other tests run on Docker Engine 28. Older versions were not tested.

PostgreSQL 16 is included as a container. You do not need a database server. It is private: no port is published and only the application can reach it.

### Which launcher needs what

| Launcher | Required | Optional |
| --- | --- | --- |
| `install.sh` (Linux, macOS, WSL2) | Bash, Docker with Compose | |
| `install.ps1` (Windows) | Windows PowerShell 5.1 or PowerShell 7, Docker with Compose | |
| Double-click launchers | Docker with Compose | Node.js 20 or later for the graphical wizard. Without it the script above runs instead. |
| Host updater | Linux, root, Docker | |

Git is optional: you can download the source from GitHub instead. No launcher needs root or administrator rights by itself, but your user must be allowed to use Docker.

## Network

| Use | Needs |
| --- | --- |
| On the server itself | Nothing. Open `http://127.0.0.1:8080`. |
| From other computers | A domain name, a certificate and an HTTPS reverse proxy such as Caddy or Nginx **on the same server**. |

- **Ports:** the application listens on `127.0.0.1` only, on the first free port from 8080 to 8099, or on the one you choose. The wizard uses 18480 or the next free port while it runs. For access from other computers, open 443 for the proxy. Never publish 8080.
- **HTTPS is required for remote sign-in.** The session cookie is marked `Secure`, so a browser does not send it over plain HTTP to another computer.
- **Network restriction behind a proxy:** set `MONDOIR_CM_TRUSTED_PROXIES` in `.env` to the proxy address or range as the application sees it. A restriction cannot rely on a hop count.
- **Behind a proxy,** set `TRUST_PROXY_HOPS=1` in `.env`. Otherwise everyone appears to have the address of the proxy and shares one sign-in limit.
- **Installation needs the internet** for the source, the base images and the packages that are built into the application.
- **Daily use does not.** The application starts and works without a connection.
- **Updates** come from [GitHub Releases](https://github.com/mondoir/art-collection-management/releases) of the designated release repository and from nowhere else. The server needs to reach GitHub to look for them. Building one needs the same sources as the installation.
- **Copies of backups to S3-compatible storage** are optional and need HTTPS to your provider.

## Browsers

The server needs no browser. The people who use it need a current one, with JavaScript and cookies.

Tested on Linux with current Chromium, Firefox and WebKit (the engine of Safari), at widths from 375 to 1920 pixels. Safari on Apple devices and Edge were not tested.

## Disk space

A new installation used **3.8 GB** including Ubuntu, Docker and the images. After use, one backup and one upgrade it was **5.6 GB**.

Add these:

| Part | Space |
| --- | --- |
| Images | Up to 5 MiB for each display image and 512 KiB for its thumbnail |
| PDF documents | Up to 10 MiB each |
| Database | About 60 MiB for 10,000 works with 100,000 audit events |
| Backups kept on the server | About the size of images and PDFs for each. Daily backups are kept for 14 days unless you change it |
| Free space for an upgrade | 4 times the database, plus all files including local backups, plus 256 MiB. Allow 2 GB more for building |
| After an upgrade | The previous database and files stay as a way back until you remove them |

**Example: 10,000 works, 100 MiB of images and PDFs, 14 daily backups.** This is a calculation from the table above.

| | |
| --- | --- |
| System, Docker and application | 3.8 GB |
| Database and files | 0.2 GB |
| 14 backups of about 105 MiB | 1.5 GB |
| Free space for one upgrade | 0.25 + 1.6 + 0.25 + 2 = 4.1 GB |
| **Total** | **9.6 GB, so 40 GB leaves room to grow** |

**Example: 5,000 works with 4 GB of images and PDFs, 5 backups kept.** The system and the collection need 3.8 + 4 GB and the backups 5 x 4 = 20 GB. An upgrade needs space for all of it again, 24 + 2.5 GB. The total is about 54 GB, so choose 80 GB. With the normal 14 daily backups it is about 126 GB.

- The five newest backups are always kept. You can shorten the period for the others.
- A restore needs free space for the uploaded file, for its images and PDFs and for the safety backup of the present collection. The replaced files stay for at least 30 days, until an administrator approves their removal.
- In a test, a collection with 900 MiB of files held 16 GB in the application's data folder after four backups and four restores in one sitting, because every backup, safety backup and replaced file was still kept. Plan disk space for repeated restores.

Keep a copy of your backups and of the backup passphrase away from the server.

## Large collections

| Work | Result |
| --- | --- |
| 10,000 works, 100,000 audit events, 30 images (99 MiB), ten simulated people | Completed on both servers. This is not a test with 10,000 images |
| 2,001 works with 3.24 GiB of generated images and PDFs, on the smallest tested server | One backup made in the application in 73 seconds while 73 records were entered. The server was then discarded. A new installation took the file over a connection that was interrupted (78 seconds), checked every file (49 seconds) and restored it (104 seconds). Every compared record and all 1,240 files were identical. |
| 50,000 small works with 200,000 audit events, application limit 2 GiB | Backed up, checked and restored. The restore took 108 seconds. Not measured on a whole server. Historical result, not repeated for 1.0.80 |
| 100,000 small works with 400,000 audit events, application limit 2 GiB | Backed up, with a notice that a check or restore needs more memory. Both were refused until then. Historical result, not repeated for 1.0.80 |
| 2,000 works with 3.24 GiB of generated images and PDFs, on the smallest tested server, using the [encrypted copy with server settings](OPERATOR-RECOVERY.md#optional-encrypted-copy-with-the-server-settings) | The application was stopped for 290 seconds while the copy was made. The 3.3 GiB copy moved off the server in 69 seconds over a local connection. On a new server the check took 18 seconds and the restore to the first sign-in 121 seconds. |
| More than ten people at once, or more than 10,000 works | Not measured on a whole server |

A refusal leaves the collection unchanged. Increase available memory and try the same backup again. These are measurements, not record limits.

Each server-loss drill used two virtual machines in sequence on one runner, not two independent physical hosts. Remote storage was simulated. Test recovery separately with your own infrastructure and recovery targets.

For the loss of the whole server, keep downloaded backups or [off-site copies](OPERATOR-RECOVERY.md#remote-backup-retention), and practise the recovery on another computer before you rely on it. Operators can also make an [encrypted copy with the server settings](OPERATOR-RECOVERY.md#optional-encrypted-copy-with-the-server-settings).

## What was measured

Each server was a virtual machine with exactly the size in the first table, on a GitHub-hosted runner. It ran Ubuntu 24.04.5 LTS (kernel 6.8.0-155), x86-64, Docker Engine 29.10.2 and Compose 5.8.1. `install.sh` installed the exported source of version 1.0.80. Memory, processor and disk were read every second.

The team was ten simulated people, driven by a script with generated records. Each asked for a list, a search, a record, an image, the overview or the loans once a second for three minutes. No request was refused. The collection had 10,000 works, 100,000 audit events and 30 images (99 MiB). Its database took 54 MiB and its backup 103 MiB.

| | 2 vCPU, 4 GB | 4 vCPU, 8 GB |
| --- | --- | --- |
| Build and start | 39 seconds | 67 seconds |
| Typical answer, median | 13 to 120 ms | 49 to 272 ms |
| Slowest 5 percent of answers began at | 37 to 224 ms | 92 to 399 ms |
| Create a backup | 4.5 seconds | 9.7 seconds |
| Check a backup | 3.2 seconds | 8.3 seconds |
| Restore a backup | 25.3 seconds | 57.0 seconds |
| Upgrade | 55 seconds | 111 seconds |

The larger server was slower in this run. Runners differ, so do not compare speed between the two sizes. Build times also depend on the connection.

| Highest use of the whole server | Memory, 4 GB server | Memory, 8 GB server | Processor, 4 GB server | Processor, 8 GB server |
| --- | --- | --- | --- | --- |
| Ubuntu and Docker only | 542 MiB | 543 MiB | 0 % | 0 % |
| Installation | 1,056 MiB | 1,281 MiB | 40 % | 52 % |
| Ten people at work | 862 MiB | 1,028 MiB | 27 % | 45 % |
| Backup, check and restore | 1,135 MiB | 1,304 MiB | 42 % | 35 % |
| Upgrade | 1,213 MiB | 1,965 MiB | 26 % | 42 % |

Memory is the highest value, processor the mean. No swap was used and nothing was stopped for lack of memory. Memory does not include the file cache, which Linux gives back when it is needed.

These figures come from run 52098911275, made with the maintainers' host sizing script. The upgrade used a package signed for the test. No signed release was used.

Repeat runs vary. Run 52161737145, on 27 December 2026, used up to 1,577 MiB during the upgrade on the 4 GB server. It took up to 105 seconds for the 900 MiB restore below, 158 seconds for the server-loss restore above, and 338 seconds of stopped application for the encrypted copy. Allow for slower results than the tables show.

## Memory under large restores

A separate test limited only the application container, on a runner with more memory than the servers above. Each backup was downloaded and restored over the local connection, so no network speed is included.

| Restore of generated PDFs | Limit 2 GiB | Limit 4 GiB |
| --- | --- | --- |
| 180 MiB | 35 seconds | 35 seconds |
| 900 MiB | 78 seconds | 73 seconds |
| Application process, highest, at 900 MiB | 515 MiB | 584 MiB |
| Whole container including file cache, highest, at 900 MiB | 2,048 MiB | 3,659 MiB |

The container reached the 2 GiB limit because Linux counts its file cache there and reclaims it. Nothing was stopped for lack of memory.
