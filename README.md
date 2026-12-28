# Lamboard

**English** · [Français](README.fr.md)

Lamboard is a fork of [Vikunja](https://vikunja.io) v2.9.1 with a reworked interface (inspired by Linear and Plane) and per-project ntfy notifications. Development happens in a private Git repository; releases are published on GitHub ([`KilianMahe/Lamboard`](https://github.com/KilianMahe/Lamboard)).

## Preview

The screenshots show the French interface; Lamboard follows each user's language setting.

| Overview | Kanban |
| --- | --- |
| ![Overview: today's counters, tasks grouped by parent project then sub-project, recently viewed projects](docs/screenshots/vue-ensemble.png) | ![Kanban with the default columns chosen in the personal settings](docs/screenshots/kanban.png) |
| **Overview**: today's counters, tasks grouped by parent project then by sub-project, recently viewed projects. | **Kanban**: restyled cards, sorting, default columns chosen in the settings. |

| Calendar | Projects |
| --- | --- |
| ![Week calendar with the tasks of every project on an hour grid](docs/screenshots/calendrier.png) | ![Projects page with top-level projects as squares](docs/screenshots/projets.png) |
| **Calendar**: tasks of every project by month or by week, with hours. | **Projects**: top-level projects as squares. |

| Project page | Task detail |
| --- | --- |
| ![Project page with its progress, sub-projects and settings](docs/screenshots/projet.png) | ![Task detail with description, checklist and comments](docs/screenshots/tache.png) |
| **Project page**: progress, sub-projects and settings in one place. | **Task**: description, checklist, properties and comments. |

| Mobile |
| --- |
| <img src="docs/screenshots/mobile.png" alt="Overview on mobile with the floating bar" width="260"> |
| **Mobile**: floating bar (menu, home, projects) that hides while scrolling. |

## What Lamboard adds

**Interface**

- Light theme with a gradient sidebar, collapsible project tree, search and settings menu at the bottom of the sidebar.
- Projects page: top-level projects as squares; each one opens a page with its progress, settings, sub-projects and a shortcut to its tasks.
- Overview: greeting, three task counters, recent projects with progress.
- Kanban with new cards (card movement animations kept) and a choice of sort order inside the columns; restyled List and Table views.
- Live updates: a task or column changed on another computer or through MCP shows up in the open kanban, list, table, Gantt, calendar or task, and a project created, renamed, shared or deleted shows up in the sidebar and on the projects page, without reloading the page.
- Several images at once in descriptions and comments: image button, paste or drag and drop.
- "New task" dialog: quick-add magic in the title, due date shortcuts, reminders, advanced options (start, end, repeat).
- Login screen and settings pages in the Lamboard style.
- Floating bar at the bottom of the screen on mobile (menu, home, projects).
- "Upcoming" page that takes start and end dates into account, not only the due date.
- Overview grouped by parent project, then by sub-project.
- Columns created for every new kanban configurable in *Settings › General*.
- "Powered by Vikunja" link always visible at the bottom of the sidebar.
- Complete French translation.

**Calendar**

- Month and week calendar, for each project (*Calendar* tab, sub-projects included) and across all projects (*Calendar* in the sidebar). Tasks with a start and an end span several days.
- Drag a task to another day to move its dates; click a day to create a task due that day.
- The week shows hours: tasks with a time of day sit on an hour grid (drag to change the time in 15-minute steps, click a slot to create a one-hour task); tasks over several days or without a time stay in the *All day* band.
- A project's *Calendar* tab can be hidden in *Edit views*, and a project can be left out of the home page in *Edit project*. Both choices are personal.
- Google Calendar import (*Settings › Imported calendars*): paste the secret iCal address of a calendar and choose a project. Events become tasks and are synchronised one way every 15 minutes (or on demand): future events, recurring events within 30 days; a changed event updates its task, a deleted event sends it to the trash. Nothing is ever written back to Google.

**Notifications**

- ntfy configured in the user profile (server, topic, access token or username and password, test button).
- Webhooks created and edited in *Settings › Webhooks*.
- Per project (*Project settings › Notifications*): event × channel matrix (ntfy, email, one column per webhook), project ntfy topic and an option to apply the rules to sub-projects.
- Webhooks that belong to a project (created in Vikunja or through the API) keep working and are listed on that page, where they can be enabled again or deleted.

**API**

- `/api/v1` is unchanged: existing clients (including the Vikunja MCP) keep working.
- New routes only under `/api/v2`: `/user/settings/ntfy`, `/user/settings/ntfy/test`, `/notification-rules/events`, `/projects/{project}/notification-rules`, `/user/settings/calendar-sources`, `/user/settings/project-preferences`, `/projects/{project}/preferences`.

## Migrating from an existing Vikunja instance

1. On the old instance: *Settings › Export your data*, then download the ZIP.
2. On Lamboard: *Settings › Import from other services › Vikunja* and upload that ZIP.

Projects, sub-projects, tasks, labels and comments are recreated.

## Running with Docker

The published image (amd64 and arm64) is on GitHub Container Registry:

```sh
docker run -p 3456:3456 -e VIKUNJA_SERVICE_PUBLICURL=http://localhost:3456/ \
  -v ./files:/app/vikunja/files -v ./db:/db ghcr.io/kilianmahe/lamboard:latest
```

To build the image from source:

```sh
docker build -t lamboard .
docker run -p 3456:3456 -e VIKUNJA_SERVICE_PUBLICURL=http://localhost:3456/ \
  -v ./files:/app/vikunja/files -v ./db:/db lamboard
```

`VIKUNJA_SERVICE_PUBLICURL` is required: it is the address you open Lamboard at (replace `localhost` with the server's name or IP). Without it, the container stops at startup. The `files` and `db` volumes keep attachments and the database across restarts.

To stay compatible with existing Vikunja installations, the configuration keeps the original names: `VIKUNJA_*` variables, `config.yml`, the `/app/vikunja` binary and folder, and the `X-Vikunja-*` webhook headers. An existing Vikunja configuration works as is.

### With PostgreSQL (Docker Compose)

Save this as `compose.yaml`, then replace the passwords and the secret:

```yaml
services:
  lamboard:
    image: ghcr.io/kilianmahe/lamboard:latest
    environment:
      VIKUNJA_SERVICE_PUBLICURL: http://localhost:3456/
      VIKUNJA_SERVICE_SECRET: change-me-to-a-long-random-string
      VIKUNJA_DATABASE_TYPE: postgres
      VIKUNJA_DATABASE_HOST: db
      VIKUNJA_DATABASE_USER: lamboard
      VIKUNJA_DATABASE_PASSWORD: change-me
      VIKUNJA_DATABASE_DATABASE: lamboard
    ports:
      - 3456:3456
    volumes:
      - ./files:/app/vikunja/files
    depends_on:
      db:
        condition: service_healthy
    restart: unless-stopped

  db:
    image: postgres:18
    environment:
      POSTGRES_USER: lamboard
      POSTGRES_PASSWORD: change-me
      POSTGRES_DB: lamboard
    volumes:
      - ./db:/var/lib/postgresql
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U $${POSTGRES_USER} -d $${POSTGRES_DB}"]
      interval: 5s
      start_period: 30s
    restart: unless-stopped
```

```sh
mkdir -p files && sudo chown 1000:1000 files   # Lamboard runs as uid 1000
docker compose up -d
```

`VIKUNJA_DATABASE_PASSWORD` must match `POSTGRES_PASSWORD`. `VIKUNJA_SERVICE_SECRET` signs the login sessions: use a long random string (for example `openssl rand -hex 32`) and keep it across updates. Lamboard creates its tables on first start. The `files` and `db` folders hold attachments and the database.

To enable the admin panel for a user, run this inside the container:

```sh
/app/vikunja/vikunja user set-admin <username> --admin
```

## Development

- Go backend: `go tool mage build`, tests with `go tool mage test:feature` and `go tool mage test:web`.
- Vue 3 frontend: `cd frontend && pnpm install && pnpm dev`, then `pnpm lint`, `pnpm typecheck`, `pnpm test:unit`.
- Generated API client: `go tool mage generate:frontendClient`.
- API checks: `go tool mage check:apiV1Frozen` (v1 frozen) and `go tool mage check:apiV2Compat`.
- README screenshots: `cd frontend && node scripts/readme-screenshots.mjs`, with the API and `pnpm vite --port 4173` running locally (creates a "demo" account with sample data).
- Updating from upstream Vikunja: follow the `sync-upstream` skill in [`.agents/skills/sync-upstream`](.agents/skills/sync-upstream/SKILL.md).

CI runs the frontend, backend and API checks on every pull request.

## Upstream project

The general documentation (installation, configuration, building) is Vikunja's: [vikunja.io/docs](https://vikunja.io/docs/). Consider [supporting the upstream project](https://vikunja.io/support/).

## License

Like Vikunja, which it derives from, most of the repository is licensed under [AGPL‑3.0‑or‑later](LICENSE). The contents of [`desktop/`](desktop/) are licensed under [GPL‑3.0‑or‑later](desktop/LICENSE).

Unsplash background images are distributed under the [Unsplash license](https://unsplash.com/license), which requires crediting the photographer and Unsplash.
