import { getSecret } from "../config/secrets.js";

// L'API WebUI de qBittorrent utilise un cookie de session (pas de clé API), obtenu via
// /api/v2/auth/login. Pas de notion d'expiration documentée de façon fiable : on se
// reconnecte simplement à chaque appel plutôt que de gérer un cache de session fragile
// (un torrent-poll toutes les minutes, le coût d'un login en plus est négligeable).

function baseUrl() {
  const url = getSecret("QBITTORRENT_URL");
  if (!url) throw new Error("QBITTORRENT_URL is not configured");
  return url.replace(/\/$/, "");
}

export function isConfigured() {
  return Boolean(
    getSecret("QBITTORRENT_URL") && getSecret("QBITTORRENT_USERNAME") && getSecret("QBITTORRENT_PASSWORD")
  );
}

async function login(url, username, password) {
  const res = await fetch(`${url}/api/v2/auth/login`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      // qBittorrent exige que Referer (et/ou Origin) corresponde exactement au Host
      // appelé (protection CSRF de son WebUI), sinon le login échoue silencieusement
      // (body "Fails.") même avec des identifiants corrects — sans ces headers, c'était
      // systématique, quels que soient les identifiants fournis.
      Referer: url,
      Origin: url,
    },
    body: new URLSearchParams({ username, password }),
  });
  if (res.status === 403) {
    throw new Error(
      "Accès bloqué (403) : qBittorrent bannit temporairement les IP après plusieurs " +
        "échecs de connexion (réglage \"Ban client after consecutive failures\" dans " +
        "Options > WebUI). Attends la fin du bannissement (quelques minutes) ou désactive " +
        "ce réglage, puis réessaie."
    );
  }
  // La présence du cookie de session est le seul signal de succès fiable sur toutes
  // les versions : les versions récentes (vues en conditions réelles : qBittorrent
  // répondant 204 No Content, corps vide) n'envoient plus le texte "Ok."/"Fails." du
  // corps documenté pour les versions 4.1-4.6 — se fier à ce texte rejetait à tort un
  // login qui avait pourtant réussi.
  const setCookie = res.headers.get("set-cookie");
  const cookie = setCookie?.split(";")[0];
  if (cookie) return cookie;

  if (!res.ok) throw new Error(`Connexion qBittorrent échouée : ${res.status}`);
  throw new Error("Identifiants qBittorrent invalides");
}

async function withSession(url, username, password, fn) {
  const cookie = await login(url, username, password);
  return fn(cookie);
}

// Liste les torrents connus de qBittorrent, avec leur nom, progression et chemin de
// contenu — suffisant pour retrouver par titre une release envoyée par Gamarr et
// vérifier si son téléchargement est terminé. Restreinte à QBITTORRENT_CATEGORY si
// renseignée (voir settings.js) : Prowlarr n'expose aucun moyen de choisir la
// catégorie par requête de grab (fixée une fois pour toutes dans ses propres réglages
// Download Client), donc impossible de la lui imposer depuis Gamarr — mais filtrer ici
// la liste des torrents regardés évite un faux-positif avec un téléchargement sans
// rapport présent dans la même instance qBittorrent.
export async function listTorrents() {
  const url = baseUrl();
  const username = getSecret("QBITTORRENT_USERNAME");
  const password = getSecret("QBITTORRENT_PASSWORD");
  const category = getSecret("QBITTORRENT_CATEGORY");

  return withSession(url, username, password, async (cookie) => {
    const infoUrl = new URL(`${url}/api/v2/torrents/info`);
    if (category) infoUrl.searchParams.set("category", category);

    const res = await fetch(infoUrl, { headers: { Cookie: cookie } });
    if (!res.ok) throw new Error(`Liste des torrents qBittorrent échouée : ${res.status}`);
    const data = await res.json();
    return data.map((t) => ({
      hash: t.hash,
      name: t.name,
      progress: t.progress, // 0..1
      state: t.state,
      contentPath: t.content_path || null,
      savePath: t.save_path || null,
    }));
  });
}

export async function testQbittorrentConnection(url, username, password, category) {
  const cleanUrl = (url || "").replace(/\/$/, "");
  try {
    return await withSession(cleanUrl, username, password, async (cookie) => {
      if (!category) return { valid: true };

      // La catégorie n'existant pas encore dans qBittorrent n'est pas bloquant (elle
      // peut être créée après coup), mais vaut la peine d'être signalé : sans elle,
      // aucun torrent ne remontera jamais du filtre appliqué dans listTorrents().
      const res = await fetch(`${cleanUrl}/api/v2/torrents/categories`, { headers: { Cookie: cookie } });
      if (!res.ok) return { valid: true };
      const categories = await res.json();
      if (!categories[category]) {
        return { valid: true, message: `Connecté, mais la catégorie "${category}" n'existe pas encore dans qBittorrent` };
      }
      return { valid: true };
    });
  } catch (err) {
    return { valid: false, message: err.message };
  }
}
