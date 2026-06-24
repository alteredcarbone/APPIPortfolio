# Portfolio API

API Cloudflare Worker pour le portfolio. Elle stocke les projets, les liens sociaux et les messages du formulaire de contact dans une base Cloudflare D1.

## Endpoints

- `GET /api/health`
- `GET /api/projects`
- `GET /api/projects/:id`
- `GET /api/social-links`
- `POST /api/contact`
- `GET /api/contact-messages` avec `Authorization: Bearer <ADMIN_API_TOKEN>`
- `PATCH /api/contact-messages/:id/status` avec `Authorization: Bearer <ADMIN_API_TOKEN>`
- `POST /api/projects` avec `Authorization: Bearer <ADMIN_API_TOKEN>`
- `PUT /api/projects/:id` avec `Authorization: Bearer <ADMIN_API_TOKEN>`
- `DELETE /api/projects/:id` avec `Authorization: Bearer <ADMIN_API_TOKEN>`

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

Configurer les variables:

```bash
npx wrangler secret put ADMIN_API_TOKEN
```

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

Wrangler expose generalement l'API sur `http://localhost:8787`.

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
