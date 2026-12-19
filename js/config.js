/* Configuration de Kovly.
   Mode deux téléphones : collez ici l'URL et la clé « anon public » de votre projet Supabase
   (Supabase → Project Settings → API). Cette clé est publique par conception : elle peut être dans le site.
   Laissez vide pour utiliser PeerJS (connexion directe, moins fiable sur certaines 4G). */
window.KOVLY_CONFIG = {
  supabaseUrl: 'https://rpzfnqkbgysvwasmkbkr.supabase.co',      // ex. 'https://abcdefgh.supabase.co'
  supabaseAnonKey: 'sb_publishable_Bigt0qHfEUdCPdQPYScZwg_dzxOUkm7',  // ex. 'eyJhbGciOi...'
  // Notifications push : clé publique VAPID (la clé privée reste dans les secrets Supabase, jamais ici).
  vapidPublicKey: 'BAg_SvRlptjluMbgWWp5zjtaVrXNN7jsLuCQCP4sIlGnFBcfHQS723LUYyfQMEHAYMsikQLxHVOF8cO10VrBQf8',
};
