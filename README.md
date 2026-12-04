# Portfolio API

API Cloudflare Worker pour le portfolio. Elle stocke les projets, les liens sociaux et les messages du formulaire de contact dans une base Cloudflare D1.

## Endpoints

- `GET /api/health`
- `GET /api/projects`
- `GET /api/projects/:id`
- `GET /api/social-links`
- `POST /api/contact`
- `POST /api/admin/login` avec le champ JSON `password`
- `GET /api/admin/session` et `DELETE /api/admin/session` pour vérifier et révoquer une session
- `GET /api/contact-messages`, `PATCH /api/contact-messages/:id/status` et les écritures sur `/api/projects` requièrent un jeton de session `Authorization: Bearer <jeton>` obtenu à la connexion.

## Installation

```bash
npm install
```

## Configuration D1

Créer la base:

```bash
npx wrangler d1 create portfolio-db
```

Copier le `database_id` obtenu dans `wrangler.toml`, a la place de `00000000-0000-0000-0000-000000000000`.

En production, remplacer aussi `CORS_ORIGIN` dans `wrangler.toml` par l'URL du site, par exemple:

```toml
[vars]
CORS_ORIGIN = "https://ton-site.pages.dev"
```

## Base locale

```bash
npm run db:migrate:local
npm run dev
```

Wrangler expose généralement l’API sur `http://localhost:8787`. Les tests du Worker se lancent avec `npm test`.

## Connexion à l’administration

En local, copie `.dev.vars.example` dans `.dev.vars`, renseigne `ADMIN_PASSWORD`, puis applique les migrations et démarre le Worker. Ouvre la page `/admin` du frontend et saisis ce mot de passe.

En production, applique les migrations D1, déploie le Worker puis configure le mot de passe depuis le dossier `Backend`. La commande demande le secret de façon interactive.

```bash
npx wrangler secret put ADMIN_PASSWORD
```

Le Worker accepte l’ancien secret `ADMIN_API_TOKEN` comme mot de passe tant que `ADMIN_PASSWORD` est absent. Le navigateur conserve seulement un jeton de session dans l’onglet. La session expire au bout de huit heures ou dès la déconnexion. Un changement de mot de passe invalide les sessions existantes.

## Formulaire de contact

Le Worker applique une limite Cloudflare de cinq tentatives par minute et par adresse IP, dans chaque point de présence. Une requête refusée reçoit un statut `429` et un en-tête `Retry-After`. Le formulaire envoie aussi un champ piège `website` qui doit rester vide.

Après l’enregistrement d’un message dans D1, le Worker envoie une notification avec un lien vers l’administration. Une erreur d’envoi est journalisée sous `contact_notification_failed`. Le message reste consultable dans l’administration.

Pour la production, activer **Email Sending** pour `m-dupont.com` dans le tableau de bord Cloudflare et vérifier le domaine avec `npx wrangler email sending list`. Sur le plan gratuit, vérifier également l’adresse définie par `CONTACT_EMAIL_TO` comme destinataire dans le compte Cloudflare. Modifier `CONTACT_EMAIL_FROM` et `CONTACT_EMAIL_TO` dans `wrangler.toml` si nécessaire.

Avec la configuration versionnée, Wrangler simule l’envoi en développement local.

## Base distante

```bash
npm run db:migrate:remote
npm run deploy
```

## Exemple contact

```bash
curl -X POST http://localhost:8787/api/contact \
  -H "Content-Type: application/json" \
  -d "{\"last_name\":\"Dupont\",\"first_name\":\"Maxime\",\"company\":\"\",\"user_email\":\"maxime@example.com\",\"message\":\"Bonjour\"}"
```
