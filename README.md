# Kovly — jeux pour couples (PWA)

Site web installable (PWA), en français, 100 % statique : pas de serveur, pas de compte, fonctionne hors-ligne.

## Les jeux
- **La Montée** (soirée guidée) : mélange de tous les jeux qui monte en intensité carte après carte jusqu'au niveau choisi.
- **Match des envies** : chacun swipe en secret ; seules les envies communes sont révélées.
- **Action ou vérité** : 160 cartes, 4 niveaux, minuteurs, 3 jokers par joueur, scores.
- **Tu préfères** : vote secret puis révélation, avec un taux d'accord.
- **Dés coquins** : action + zone + durée.
- **Je n'ai jamais**, **Qui me connaît ?**, **Conversations** (questions profondes), **Vos cartes** (cartes perso).
- **Deux téléphones** : salle avec code à 6 lettres ou lien, synchro en direct (WebRTC via PeerJS, sans compte) pour Action ou vérité, Tu préfères, Match des envies, Qui me connaît ? et De tout et de rien. Consentement confirmé sur chaque téléphone, réactions emoji.
- **De tout et de rien** : 127 sujets sur 20 thèmes (actualité, voyage, argent, famille, rêves, culture, philo…).
- **Aujourd'hui, à deux** : sujet du jour + mission du jour (version douce ou pimentée), identiques sur les deux téléphones, avec série de jours.
- **Personnalité** : test en 16 questions qui donne un type en 4 lettres (ENFJ, ISTP…) et la compatibilité du duo ; à deux sur un téléphone, seul, ou à distance dans une salle. Test ludique, non officiel.
- **Premier lancement** : choix « un téléphone » (deux prénoms) ou « deux téléphones » (son seul prénom, puis la salle) ; un lien d'invitation mène directement à la salle.
- Code de verrouillage, vérification 18+, double consentement avant Pimenté / Extrême.

Niveaux : 🌸 Doux · 😏 Sympa · 🌶️ Pimenté · 🔥 Extrême.

## Lancer en local
```powershell
python -m http.server 5173 --bind 127.0.0.1
```
Puis ouvrir http://127.0.0.1:5173.

## Mettre en ligne
Déposez le dossier tel quel sur n'importe quel hébergeur statique en HTTPS (Netlify, Vercel, GitHub Pages, Cloudflare Pages). Le HTTPS est obligatoire pour que l'installation PWA fonctionne.

## Modifier
- Le contenu (cartes) se trouve dans `js/data.js`. `{p}` = prénom du partenaire, `|60` à la fin = minuteur de 60 s.
- Après toute modification mise en ligne, changez `VERSION` dans `sw.js` et le numéro `?v=` dans `index.html` pour forcer la mise à jour chez les utilisateurs.

## Mode deux téléphones : activer Supabase (recommandé)
Sans configuration, Kovly utilise PeerJS (connexion directe WebRTC), qui peut échouer sur certaines 4G ou Wi-Fi d'entreprise.
Avec Supabase Realtime (WebSocket sur le port 443), ça passe partout :

1. Créez un compte et un projet gratuit sur https://supabase.com.
2. Dans **Project Settings → API**, copiez le **Project URL** et la clé **anon public**.
3. Collez-les dans `js/config.js` (la clé anon est faite pour être publique).
4. Changez `VERSION` dans `sw.js` (et le `?v=` des fichiers dans `index.html`), puis remettez le site en ligne.

Aucune table n'est nécessaire : les messages passent par Realtime Broadcast et ne sont jamais enregistrés.
