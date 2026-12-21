---
name: sync-upstream
description: Met à jour Lamboard avec une nouvelle version officielle de Vikunja (go-vikunja/vikunja) en fusionnant son tag, en résolvant les conflits selon les règles du fork et en vérifiant tout avant la PR. À utiliser pour « synchroniser avec upstream », « mettre à jour depuis Vikunja », « passer à Vikunja vX.Y.Z ».
---

# Synchroniser Lamboard avec Vikunja upstream

Lamboard est un fork de Vikunja. On le garde à jour en **fusionnant les tags de release
d'upstream** (jamais la branche `main` d'upstream, jamais un rebase) dans le `main` du fork, une
version à la fois. La fusion conserve l'historique d'upstream : la synchro suivante ne repartira
que des nouveaux commits.

La version de base actuelle est notée dans la ligne « Base du fork » du `CLAUDE.md` (et dans
l'introduction du README).

## 0. Préparer

```bash
git remote get-url upstream 2>/dev/null || git remote add upstream https://github.com/go-vikunja/vikunja.git
git fetch origin && git fetch upstream --tags
BASE=v2.9.1   # la valeur de « Base du fork »
git merge-base --is-ancestor "$BASE" origin/main || echo "STOP : la base n'est pas dans l'historique de main"
git tag -l 'v*' --sort=v:refname | sed -n "/^$BASE\$/,\$p"   # versions plus récentes
```

- Choisir la **version stable suivante** (pas de `-rc`, `-alpha`, `-beta`, sauf demande).
  S'il y a plusieurs versions d'écart, les fusionner une par une, chacune dans sa PR.
- Si aucune version plus récente n'existe, s'arrêter et le dire.
- Lire ce qui change : `git log --oneline "$BASE..$TAG"`, et le `CHANGELOG.md` d'upstream
  pour la version. Noter les changements cassants, les nouvelles migrations, les nouvelles
  fonctions sous licence et toute modification de `/api/v1`.

## 1. Fusionner

```bash
TAG=vX.Y.Z
git -c core.autocrlf=false worktree add ../wt-sync -b "sync/$TAG" origin/main
cd ../wt-sync
git merge --no-ff "$TAG" -m "chore(sync): fusionner Vikunja $TAG"
git diff --name-only --diff-filter=U    # fichiers en conflit
```

## 2. Résoudre les conflits

| Fichier | Règle |
|---|---|
| `pkg/**/fork_*.go`, `frontend/src/**/fork*`, `styles/fork/`, `pkg/forkfeatures/` | Propres au fork : garder notre version, puis l'adapter si une API d'upstream a changé. |
| Fichier d'upstream avec des blocs `Fork:` | Partir de la version d'upstream et y remettre chaque bloc `Fork:` (`git show ORIG_HEAD:<fichier> \| grep -n "Fork:"` pour les retrouver). |
| `pkg/license/` | Toujours la version d'upstream, sans retouche (voir AGENTS.md). |
| `.github/workflows/` | Supprimés dans le fork : `git rm -r .github/workflows` s'ils reviennent. Ne jamais toucher à `.github/workflows/docker-publish.yml` s'il existe déjà côté fork. |
| `frontend/src/i18n/lang/en.json` | Version d'upstream + nos clés `fork.*` + nos textes « Lamboard ». |
| `frontend/src/i18n/lang/fr-FR.json` | Notre version ; on la complète à l'étape 3. |
| Autres langues | Version d'upstream. |
| `go.sum`, `pnpm-lock.yaml`, client API généré | Ne pas fusionner à la main : prendre la version d'upstream, puis régénérer (`go mod tidy`, `cd frontend && pnpm install`, `go tool mage generate:frontendClient`). |
| `README.md`, `README.fr.md`, `CLAUDE.md` | Toujours les nôtres. |

Garder partout les identifiants techniques `vikunja` (module Go, binaire, variables `VIKUNJA_*`,
en-têtes `X-Vikunja-*`, `/app/vikunja`) : ne pas les renommer en Lamboard.

## 3. Contrôles propres au fork

Lancer chaque commande et traiter ce qu'elle renvoie.

1. **Fonctions sous licence.** Toute nouvelle vérification de licence hors de `pkg/license` et
   `pkg/forkfeatures` doit passer par `forkfeatures` :
   ```bash
   git grep -n "license\.\(IsFeatureEnabled\|EnabledProFeatures\)" -- 'pkg/**/*.go' ':!pkg/license' ':!pkg/forkfeatures' ':!*_test.go'
   ```
   Seul `pkg/audit/listener.go` (journaux d'audit, restés sous licence) doit apparaître.
   Remplacer les autres par `forkfeatures.IsEnabled` / `forkfeatures.EnabledProFeatures`.
   Une **nouvelle** fonction payante n'est pas débloquée d'office : la laisser sous licence et
   créer un ticket dans le suivi pour que Kilian décide.
2. **Tests de la barrière de licence.** Les nouveaux tests d'upstream qui attendent un refus sans
   licence pour le suivi du temps, les invitations ou l'administration doivent appeler
   `t.Cleanup(forkfeatures.DisableForTests())`.
3. **Nom visible.** Les nouveaux textes d'upstream qui disent « Vikunja » pour désigner
   l'application passent à « Lamboard » (pas ceux qui parlent du projet amont ou du format
   d'export Vikunja) :
   ```bash
   git diff "$BASE" "$TAG" -- frontend/src/i18n/lang/en.json | grep '^+' | grep -i vikunja
   ```
4. **Traductions françaises.** Traduire toutes les clés manquantes :
   ```bash
   python3 .agents/skills/sync-upstream/missing_fr.py --json > /tmp/fr-todo.json
   # écrire /tmp/fr.json = {clé: traduction}, en gardant les {placeholders} et les « | » de pluriel
   python3 .agents/skills/sync-upstream/missing_fr.py --apply /tmp/fr.json
   python3 .agents/skills/sync-upstream/missing_fr.py   # doit afficher « 0 missing »
   ```
5. **Migrations.** Les nouvelles migrations d'upstream ne doivent pas réutiliser l'ID d'une
   migration `Fork:` (`git grep -n "Fork:" pkg/migration`).
6. **API v1.** `/api/v1` est figée dans Lamboard. Si `check:apiV1Frozen` échoue à cause d'un
   changement d'upstream, **ne pas annuler le changement soi-même** : s'arrêter et demander à
   Kilian.

## 4. Vérifier

```bash
export VIKUNJA_SERVICE_ROOTPATH=$(pwd)
GOTOOLCHAIN=auto go build ./... && GOTOOLCHAIN=auto go tool mage check:golangci
GOTOOLCHAIN=auto go tool mage test:feature && GOTOOLCHAIN=auto go tool mage test:web
GOTOOLCHAIN=auto go tool mage check:translations
GOTOOLCHAIN=auto go tool mage check:apiV1Frozen main
GOTOOLCHAIN=auto go tool mage check:apiV2Compat main
cd frontend && pnpm install && pnpm lint && pnpm typecheck && pnpm test:unit --run && pnpm build
```

Puis lancer l'application en local et regarder la vue d'ensemble, le kanban, une tâche et la
barre mobile : les changements de composants d'upstream peuvent casser le thème du fork sans
faire échouer un test. Refaire les captures du README si l'interface a changé
(`cd frontend && node scripts/readme-screenshots.mjs`).

## 5. Livrer

- Mettre à jour la ligne « Base du fork » du `CLAUDE.md` et la mention de version dans
  l'introduction des README (anglais et français).
- PR « chore(sync): Vikunja $TAG » sur le Forgejo, avec : les points marquants de la version,
  les conflits résolus et les adaptations du fork. Suivre la procédure « Branches et PR » du
  `CLAUDE.md` (push, CI, fusion).
- **Fusionner la PR par un commit de fusion**, jamais en squash ni en rebase : sinon l'historique
  d'upstream est perdu et la synchro suivante reprend tous les conflits.
- Tenir le suivi à jour (tâche en Doing, puis Done avec le lien de la PR).
- Pas de release sans l'accord de Kilian.

Une session dans le cloud ne joint pas le Forgejo : elle prépare la branche, puis la session sur
le PC de Kilian pousse et ouvre la PR.
