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

// Liste tous les torrents connus de qBittorrent (toutes catégories), avec leur nom,
// progression et chemin de contenu — suffisant pour retrouver par titre une release
// envoyée par Gamarr et vérifier si son téléchargement est terminé.
export async function listTorrents() {
  const url = baseUrl();
  const username = getSecret("QBITTORRENT_USERNAME");
  const password = getSecret("QBITTORRENT_PASSWORD");

  return withSession(url, username, password, async (cookie) => {
    const res = await fetch(`${url}/api/v2/torrents/info`, { headers: { Cookie: cookie } });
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

export async function testQbittorrentConnection(url, username, password) {
  const cleanUrl = (url || "").replace(/\/$/, "");
  try {
    await login(cleanUrl, username, password);
    return { valid: true };
  } catch (err) {
    return { valid: false, message: err.message };
  }
}
