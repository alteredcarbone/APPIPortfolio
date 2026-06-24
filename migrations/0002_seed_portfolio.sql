INSERT INTO projects (
  id,
  title,
  description,
  stacks,
  github_url,
  demo_url,
  featured,
  sort_order,
  is_published
)
VALUES
  (
    1,
    'Booki',
    'Integration d''une page d''accueil responsive en HTML et CSS. Ce projet pourra evoluer avec l''ajout de fonctionnalites et d''ameliorations futures.',
    '["HTML","CSS","Responsive"]',
    'https://github.com/alteredcarbone/Projet-1',
    'https://projet-1-5es.pages.dev/',
    0,
    1,
    1
  ),
  (
    2,
    'Kasa',
    'Application React avec composants, routing et SCSS. Une evolution future est envisagee pour ameliorer certaines fonctionnalites et le confort d''utilisation.',
    '["React","SCSS","JavaScript"]',
    'https://github.com/alteredcarbone/Projet-4',
    'https://projet-4.pages.dev/',
    0,
    2,
    1
  ),
  (
    3,
    'E.Leclerc Stockage',
    'Application de gestion de stocks et de matieres premieres. Calculateur pour creer les recettes qui gere automatiquement la gestion des matieres premieres.',
    '["HTML","CSS","JavaScript"]',
    NULL,
    'https://sotckageinvetory.pages.dev/',
    1,
    3,
    1
  )
ON CONFLICT(id) DO UPDATE SET
  title = excluded.title,
  description = excluded.description,
  stacks = excluded.stacks,
  github_url = excluded.github_url,
  demo_url = excluded.demo_url,
  featured = excluded.featured,
  sort_order = excluded.sort_order,
  is_published = excluded.is_published,
  updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now');

INSERT INTO social_links (
  platform,
  url,
  sort_order,
  is_active
)
VALUES
  ('GitHub', 'https://github.com/alteredcarbone', 1, 1),
  ('Instagram', 'https://www.instagram.com/maxime_dupont_46/', 2, 1),
  ('Twitter / X', 'https://x.com/altered_carbone', 3, 1),
  ('LinkedIn', 'https://www.linkedin.com/in/maxime-dupont-402ab1242/', 4, 1)
ON CONFLICT(platform) DO UPDATE SET
  url = excluded.url,
  sort_order = excluded.sort_order,
  is_active = excluded.is_active,
  updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now');
