UPDATE projects
SET description = 'Intégration d’une maquette de réservation d’hébergements en HTML et CSS.',
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE id = 1
  AND demo_url = 'https://projet-1-5es.pages.dev/'
  AND description = 'Integration d''une page d''accueil responsive en HTML et CSS. Ce projet pourra evoluer avec l''ajout de fonctionnalites et d''ameliorations futures.';

UPDATE projects
SET description = 'Application de location de logements réalisée avec React, React Router et SCSS.',
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE id = 2
  AND demo_url = 'https://projet-4.pages.dev/'
  AND description = 'Application React avec composants, routing et SCSS. Une evolution future est envisagee pour ameliorer certaines fonctionnalites et le confort d''utilisation.';

UPDATE projects
SET description = 'Un outil pour gérer les recettes et les matières premières d’un atelier de pâtisserie.',
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE id = 3
  AND demo_url = 'https://sotckageinvetory.pages.dev/'
  AND description = 'Application de gestion de stocks et de matieres premieres. Calculateur pour creer les recettes qui gere automatiquement la gestion des matieres premieres.';
