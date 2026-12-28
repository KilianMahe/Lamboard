# Lamboard

[English](README.md) · **Français**

Lamboard est un fork de [Vikunja](https://vikunja.io) v2.9.1 avec une interface retravaillée (inspirée de Linear/Plane) et des notifications ntfy par projet. Le développement se fait sur un dépôt Git privé ; les versions publiées sont sur GitHub ([`KilianMahe/Lamboard`](https://github.com/KilianMahe/Lamboard)).

## Aperçu

| Vue d'ensemble | Kanban |
| --- | --- |
| ![Vue d'ensemble : compteurs du jour, tâches groupées par projet parent puis sous-projet, projets consultés récemment](docs/screenshots/vue-ensemble.png) | ![Kanban avec les colonnes par défaut choisies dans les paramètres personnels](docs/screenshots/kanban.png) |
| **Vue d'ensemble** : compteurs du jour, tâches groupées par projet parent puis par sous-projet, projets consultés récemment. | **Kanban** : cartes restylées, tri, colonnes par défaut choisies dans les paramètres. |

| Calendrier | Projets |
| --- | --- |
| ![Calendrier de la semaine avec les tâches de tous les projets sur une grille horaire](docs/screenshots/calendrier.png) | ![Page des projets avec les projets parents en carrés](docs/screenshots/projets.png) |
| **Calendrier** : tâches de tous les projets par mois ou par semaine, avec les heures. | **Projets** : projets parents en carrés. |

| Page d'un projet | Détail d'une tâche |
| --- | --- |
| ![Page d'un projet avec son avancement, ses sous-projets et sa configuration](docs/screenshots/projet.png) | ![Détail d'une tâche avec description, liste à cocher et commentaires](docs/screenshots/tache.png) |
| **Page d'un projet** : avancement, sous-projets et configuration au même endroit. | **Tâche** : description, liste à cocher, propriétés et commentaires. |

| Mobile |
| --- |
| <img src="docs/screenshots/mobile.png" alt="Vue d'ensemble sur mobile avec la barre flottante" width="260"> |
| **Mobile** : barre flottante (menu, accueil, projets) qui se cache au défilement. |

## Ce que Lamboard ajoute

**Interface**

- Thème clair avec barre latérale en dégradé, projets en arborescence pliable, recherche et menu paramètres en bas de la barre.
- Page des projets : projets parents en carrés ; chacun ouvre une page avec son avancement, sa configuration, ses sous-projets et un accès à ses tâches.
- Vue d'ensemble : salutation, trois compteurs de tâches, projets récents avec progression.
- Kanban avec nouvelles cartes (animations de déplacement conservées) et choix du tri dans les colonnes ; vues Liste et Tableau restylées.
- Mise à jour en direct : une tâche ou une colonne modifiée sur un autre ordinateur ou par le MCP apparaît dans le kanban, la liste, le tableau, le Gantt, le calendrier ou la tâche ouverte, et un projet créé, renommé, partagé ou supprimé apparaît dans la barre latérale et sur la page des projets, sans recharger la page.
- Plusieurs images à la fois dans les descriptions et les commentaires : bouton image, collage ou glisser-déposer.
- Fenêtre « Nouvelle tâche » : quick-add magic dans le titre, raccourcis d'échéance, rappels, options avancées (début, fin, répétition).
- Écran de connexion et pages de paramètres au style de Lamboard.
- Barre flottante en bas de l'écran sur mobile (menu, accueil, projets).
- Page « À venir » qui tient compte des dates de début et de fin, pas seulement de l'échéance.
- Vue d'ensemble groupée par projet parent, puis par sous-projet.
- Colonnes créées pour chaque nouveau kanban configurables dans *Paramètres › Général*.
- Lien « Propulsé par Vikunja » toujours visible en bas de la barre latérale.
- Interface en français complète.

**Calendrier**

- Calendrier mois et semaine, par projet (onglet *Calendrier*, sous-projets inclus) et pour tous les projets (*Calendrier* dans la barre latérale). Les tâches avec un début et une fin s'étendent sur plusieurs jours.
- Glisser une tâche sur un autre jour décale ses dates ; cliquer sur un jour crée une tâche à cette date.
- La semaine affiche les heures : les tâches avec une heure sont placées sur une grille horaire (glisser pour changer d'heure par pas de 15 minutes, cliquer sur un créneau pour créer une tâche d'une heure) ; les tâches sur plusieurs jours ou sans heure restent dans la bande *Journée*.
- L'onglet *Calendrier* d'un projet peut être masqué dans *Modifier les vues*, et un projet peut être retiré de la page d'accueil dans *Modifier ce projet*. Ces deux choix sont personnels.
- Import Google Agenda (*Paramètres › Agendas importés*) : collez l'adresse secrète iCal d'un agenda et choisissez un projet. Les événements deviennent des tâches, synchronisées à sens unique toutes les 15 minutes (ou à la demande) : événements à venir, récurrences sur 30 jours ; un événement modifié met à jour sa tâche, un événement supprimé l'envoie à la corbeille. Rien n'est jamais écrit dans Google.

**Notifications**

- ntfy configuré dans le profil utilisateur (serveur, topic, jeton d'accès ou utilisateur et mot de passe, bouton de test).
- Webhooks créés et modifiés dans *Paramètres › Webhooks*.
- Par projet (*Paramètres du projet › Notifications*) : matrice événement × canal (ntfy, e-mail, une colonne par webhook), topic ntfy du projet et option d'héritage pour les sous-projets.
- Les webhooks propres à un projet (créés dans Vikunja ou par l'API) continuent de fonctionner ; ils sont listés sur cette page, où l'on peut les réactiver ou les supprimer.

**API**

- `/api/v1` est inchangée : les clients existants (dont le MCP Vikunja) continuent de fonctionner.
- Nouvelles routes uniquement sous `/api/v2` : `/user/settings/ntfy`, `/user/settings/ntfy/test`, `/notification-rules/events`, `/projects/{project}/notification-rules`, `/user/settings/calendar-sources`, `/user/settings/project-preferences`, `/projects/{project}/preferences`.

## Migrer depuis une instance Vikunja existante

1. Sur l'ancienne instance : *Paramètres › Exporter les données*, puis télécharger le ZIP.
2. Sur Lamboard : *Paramètres › Importer depuis d'autres services › Vikunja* et envoyer ce ZIP.

Projets, sous-projets, tâches, étiquettes et commentaires sont recréés.

## Lancer avec Docker

L'image publiée (amd64 et arm64) est sur GitHub Container Registry :

```sh
docker run -p 3456:3456 -e VIKUNJA_SERVICE_PUBLICURL=http://localhost:3456/ \
  -v ./files:/app/vikunja/files -v ./db:/db ghcr.io/kilianmahe/lamboard:latest
```

Pour construire l'image depuis les sources :

```sh
docker build -t lamboard .
docker run -p 3456:3456 -e VIKUNJA_SERVICE_PUBLICURL=http://localhost:3456/ \
  -v ./files:/app/vikunja/files -v ./db:/db lamboard
```

`VIKUNJA_SERVICE_PUBLICURL` est obligatoire : c'est l'adresse à laquelle vous ouvrez Lamboard (remplacez `localhost` par le nom ou l'IP du serveur). Sans elle, le conteneur s'arrête au démarrage. Les volumes `files` et `db` gardent les pièces jointes et la base entre deux redémarrages.

Pour rester compatible avec les installations Vikunja existantes, la configuration garde les noms d'origine : variables `VIKUNJA_*`, fichier `config.yml`, binaire et dossier `/app/vikunja`, en-têtes `X-Vikunja-*` des webhooks. Une configuration Vikunja fonctionne donc telle quelle.

### Avec PostgreSQL (Docker Compose)

Enregistrez ceci dans `compose.yaml`, puis remplacez les mots de passe et le secret :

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
mkdir -p files && sudo chown 1000:1000 files   # Lamboard tourne avec l'uid 1000
docker compose up -d
```

`VIKUNJA_DATABASE_PASSWORD` doit être identique à `POSTGRES_PASSWORD`. `VIKUNJA_SERVICE_SECRET` signe les sessions de connexion : mettez une longue chaîne aléatoire (par exemple `openssl rand -hex 32`) et gardez-la d'une mise à jour à l'autre. Lamboard crée ses tables au premier démarrage. Les dossiers `files` et `db` contiennent les pièces jointes et la base.

Pour activer le panneau d'administration pour un utilisateur, lancez dans le conteneur :

```sh
/app/vikunja/vikunja user set-admin <utilisateur> --admin
```

## Développement

- Backend Go : `go tool mage build`, tests avec `go tool mage test:feature` et `go tool mage test:web`.
- Frontend Vue 3 : `cd frontend && pnpm install && pnpm dev`, puis `pnpm lint`, `pnpm typecheck`, `pnpm test:unit`.
- Client API généré : `go tool mage generate:frontendClient`.
- Contrôles API : `go tool mage check:apiV1Frozen` (v1 figée) et `go tool mage check:apiV2Compat`.
- Captures du README : `cd frontend && node scripts/readme-screenshots.mjs`, avec l’API et `pnpm vite --port 4173` lancés en local (crée un compte « demo » avec des données d’exemple).
- Mise à jour depuis Vikunja : suivre le skill `sync-upstream` dans [`.agents/skills/sync-upstream`](.agents/skills/sync-upstream/SKILL.md).

La CI lance le frontend, le backend et les contrôles d'API sur chaque PR.

## Projet amont

La documentation générale (installation, configuration, compilation) reste celle de Vikunja : [vikunja.io/docs](https://vikunja.io/docs/). Pensez à [soutenir le projet amont](https://vikunja.io/support/).

## Licence

Comme Vikunja, dont il dérive, l'essentiel du dépôt est sous [AGPL‑3.0‑or‑later](LICENSE). Le contenu de [`desktop/`](desktop/) est sous [GPL‑3.0‑or‑later](desktop/LICENSE).

Les images de fond Unsplash sont distribuées sous la [licence Unsplash](https://unsplash.com/license), qui impose de citer le photographe et Unsplash.
