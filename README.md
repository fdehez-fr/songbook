# SongBook live

Appli de scène (grilles, prompteur, paroles, partitions batterie et basse, backing tracks, sons GT-100).
Elle marche sur Android, iPhone/iPad, Mac et Windows, hors connexion une fois préparée, sans Claude ni App Store.
Même principe que la Discothèque : site GitHub Pages + projet Supabase (le même que la Discothèque).

Le site ne contient que le programme. Les morceaux (backings, pochettes, PDF, paroles) sont dans Supabase,
dans un espace privé lisible seulement par les adresses de la table `songbook_members`.

| Fichier | Rôle |
|---|---|
| `index.html`, `songbook.js` | l'appli |
| `config.js` | adresse et clé publique du projet Supabase |
| `sw.js`, `manifest.webmanifest`, `icons/` | installation et fonctionnement hors connexion |
| `lib/`, `vendor/` | lecteur PDF, création de PDF, bibliothèque Supabase |
| `songbook.sql` | création des tables et de l'espace de fichiers (à lancer une fois) |

Ajouter un copain : Supabase → Table Editor → `songbook_members` → Insert row (son adresse),
puis Authentication → Users → Add user (adresse + mot de passe, « Auto confirm user » coché).

Espace gratuit Supabase : 1 Go de fichiers au total (partagé avec la Discothèque), soit une trentaine de morceaux avec leurs backings.
