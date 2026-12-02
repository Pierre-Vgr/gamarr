import path from "node:path";
import { getSecret } from "./secrets.js";
import { DATA_DIR } from "./paths.js";

// Valeurs par défaut pensées pour une arborescence type TRaSH-guides (séparer les
// médias finaux des téléchargements en cours, même sous un montage unique) :
//   data/
//     media/games/...       <- bibliothèque (LIBRARY_SUBPATH)
//     torrents/games/...    <- dépôt qBittorrent avant hardlink (DOWNLOADS_SUBPATH)
export const DEFAULT_LIBRARY_SUBPATH = "media/games";
export const DEFAULT_DOWNLOADS_SUBPATH = "torrents/games";

// Lues dynamiquement (comme les autres réglages dans secrets.json) plutôt que figées au
// démarrage : un changement dans les Paramètres s'applique immédiatement, sans
// redémarrer le conteneur.
export function getLibraryDir() {
  return path.join(DATA_DIR, getSecret("LIBRARY_SUBPATH") || DEFAULT_LIBRARY_SUBPATH);
}

export function getDownloadsDir() {
  return path.join(DATA_DIR, getSecret("DOWNLOADS_SUBPATH") || DEFAULT_DOWNLOADS_SUBPATH);
}

// Sous-dossier de la bibliothèque où atterrissent les jeux hardlinkés depuis
// qBittorrent (voir services/hardlink.js) — vide par défaut, donc directement à la
// racine de la bibliothèque comme avant ce réglage. Reste à l'intérieur de
// LIBRARY_SUBPATH (pas DATA_DIR) pour que ces jeux restent visibles/organisés dans
// l'arborescence de la bibliothèque plutôt qu'ailleurs sur le montage /data.
export function getHardlinkDestinationDir() {
  return path.join(getLibraryDir(), getSecret("HARDLINK_DESTINATION_SUBPATH") || "");
}
