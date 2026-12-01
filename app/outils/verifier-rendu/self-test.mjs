/** The self-test: each geometry defect class must be caught on an in-memory fixture. Part of `outils/verifier-rendu.mjs`, the entry point. */
import { CIBLE_MIN_PX, CONTRASTE_MIN, HAUTEUR, LARGEUR, PARAMS_ANALYSE } from './config.mjs';
import { evaluerPage, jugerResultat } from './evaluation.mjs';

// --- Auto-test : preuve que le vérificateur sait détecter chaque défaut ------------------
//
// Sans ça, un vérificateur qui ne peut jamais rougir ne vaut rien — cf. le brief de la tâche.
// Fixtures autonomes (aucun réseau, aucun fichier du projet touché) : un gabarit minimal qui
// reprend les mêmes classes que l'app réelle (`.commande`, `.xl`) avec des couleurs et tailles
// réelles des jetons M3, puis une variante par défaut à détecter.

const FOND = '#f5fafc';        // --md-surface
const TEXTE = '#0c1214';       // --md-on-surface
const CONTENEUR = '#d8dee0';   // --md-surface-container-high
const PRIMAIRE = '#003c48';    // --md-primary
const SUR_PRIMAIRE = '#ffffff'; // --md-on-primary

// `gabaritFixture`, pas `page` : ce nom-là est déjà pris par l'objet Playwright partout ailleurs
// dans ce fichier (`ctx.newPage()`), les confondre serait une source de bug silencieux.
function gabaritFixture(corps) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    html,body{margin:0;padding:0;background:${FOND};}
    #app{width:${LARGEUR}px;height:${HAUTEUR}px;overflow:hidden;background:${FOND};color:${TEXTE};
         display:flex;flex-direction:column;box-sizing:border-box;}
  </style></head><body><div id="app">${corps}</div></body></html>`;
}

const FIXTURES = [
  {
    nom: 'propre (référence)',
    html: gabaritFixture(`
      <div class="commande" style="height:64px;background:${CONTENEUR};color:${TEXTE};
           display:flex;align-items:center;padding:0 15px;">Lumières salon</div>
      <div class="xl" style="height:62px;background:${PRIMAIRE};color:${SUR_PRIMAIRE};
           display:flex;align-items:center;justify-content:center;">Retour</div>
    `),
    attendu: (j) => j.ok,
    description: 'aucun défaut : doit passer',
  },
  {
    nom: 'débordement volontaire',
    // `flex-shrink:0` est nécessaire : dans un `#app` en `display:flex;flex-direction:column`,
    // Chromium recalcule sinon `min-height:auto` sur ce bloc et le COMPRESSE à la taille de son
    // texte au lieu de le laisser déborder — trouvé par cet auto-test lui-même en premier jet
    // (la fixture ne débordait pas du tout). La vraie app y échappe parce que ses rangées
    // répétées (`.groupe`, tuiles) sont posées en CSS Grid, pas flex : une piste de grille
    // dimensionnée `auto` ne se compresse pas comme un enfant flex, donc peut réellement
    // déborder — exactement ce que ce vérificateur doit attraper.
    html: gabaritFixture(`
      <div style="height:700px;flex-shrink:0;background:${CONTENEUR};color:${TEXTE};">Bloc bien trop haut</div>
    `),
    attendu: (j) => !j.ok && /déborde/.test(j.raison),
    description: 'un bloc de 700 px dans un cadre de 585 px doit être signalé « déborde »',
  },
  {
    nom: 'cible trop petite',
    html: gabaritFixture(`
      <div class="commande" style="height:40px;background:${CONTENEUR};color:${TEXTE};">Trop bas</div>
    `),
    attendu: (j) => !j.ok && /cible trop petite/.test(j.raison),
    description: `une .commande de 40 px (< ${CIBLE_MIN_PX} px) doit être signalée`,
  },
  {
    nom: 'contraste insuffisant',
    html: gabaritFixture(`
      <div style="background:${FOND};color:${CONTENEUR};">Texte presque invisible sur son fond</div>
    `),
    attendu: (j) => !j.ok && /contraste insuffisant/.test(j.raison),
    description: `${CONTENEUR} sur ${FOND} doit tomber sous ${CONTRASTE_MIN}:1`,
  },
  {
    nom: 'texte tronqué',
    html: gabaritFixture(`
      <div style="width:50px;white-space:nowrap;overflow:hidden;background:${FOND};color:${TEXTE};">
        Ce texte est bien plus long que les cinquante pixels qui lui sont laissés
      </div>
    `),
    attendu: (j) => !j.ok && /texte tronqué/.test(j.raison),
    description: 'un texte en `white-space: nowrap` plus large que sa boîte doit être signalé',
  },
  {
    // Ronde de correction 2 : reproduit fidèlement `startupError()`/`sessionAbsente()`
    // (`demarrage.ts`) — un unique `.cap`, sans `.corps`, exactement leur gabarit réel.
    nom: 'écran de repli (Connexion impossible / Session) affiché à la place du contenu',
    html: gabaritFixture(`
      <div class="cap" style="background:${PRIMAIRE};color:${SUR_PRIMAIRE};padding:16px;">
        <div>Connexion impossible</div>
        <div>L'écran n'arrive pas à joindre la maison.</div>
      </div>
    `),
    attendu: (j) => !j.ok && /écran de repli/.test(j.raison),
    description: 'un `.cap` sans `.corps` doit être signalé, même sans aucun autre défaut géométrique',
  },
  {
    // Tâche 13 : LE défaut qui a échappé à ce vérificateur pendant six tâches — les boutons de
    // transport de la carte média sous la cible tactile (revue de la tâche 6), invisibles parce
    // que `.media-bouton` n'était dans aucune liste mesurée.
    // Ronde de correction 1 : l'intitulé promettait « .media-bouton à 57 px » alors que la
    // fixture n'écrasait QUE le rail — la sortie le disait, pas le titre. Un intitulé qui promet
    // une preuve non faite est précisément le défaut que ce plan a rencontré le plus souvent.
    // The three buttons really are 57 px; a fourth, compliant 62 px disc stays unflagged.
    nom: 'boutons de transport sous la cible tactile (.media-bouton à 57 px)',
    html: gabaritFixture(`
      <div style="width:279px;display:flex;align-items:center;gap:10px;background:${CONTENEUR};">
        <div class="bouton disque" style="width:62px;height:57px;background:${PRIMAIRE};"></div>
        <div class="bouton disque" style="width:62px;height:57px;background:${PRIMAIRE};"></div>
        <div class="bouton disque" style="width:62px;height:57px;background:${PRIMAIRE};"></div>
        <div class="conforme disque" style="width:62px;height:62px;background:${PRIMAIRE};"></div>
      </div>
    `),
    attendu: (j) => !j.ok && /cible trop petite \(57 px[^)]*bouton disque/.test(j.raison),
    description: 'trois `.media-bouton` de 57 px doivent être signalés — ils ne l\'étaient pas avant la tâche 13',
  },
  {
    // Revue tâche 15, constat I2 — LE CAS EXACT DU DÉFAUT HISTORIQUE, resté invisible jusqu'ici.
    // À la revue de la tâche 6, les boutons de transport étaient tombés à ~57 px sous le
    // `flex-shrink` par défaut : ce dernier rétrécit sur l'axe PRINCIPAL du conteneur flex, ici
    // HORIZONTAL. Les boutons perdaient donc de la largeur, pas de la hauteur — et le contrôle de
    // cible, qui ne relevait que `height`, les déclarait conformes. Cette fixture est verte sur
    // le vérificateur d'avant cette revue, rouge après.
    nom: 'boutons de transport écrasés EN LARGEUR (.media-bouton à 57 × 62) — le défaut de la tâche 6',
    html: gabaritFixture(`
      <div style="width:279px;display:flex;align-items:center;gap:10px;background:${CONTENEUR};">
        <div class="bouton disque" style="width:57px;height:62px;background:${PRIMAIRE};"></div>
        <div class="bouton disque" style="width:57px;height:62px;background:${PRIMAIRE};"></div>
        <div class="bouton disque" style="width:57px;height:62px;background:${PRIMAIRE};"></div>
      </div>
    `),
    attendu: (j) => !j.ok && /cible trop étroite[^)]*bouton disque 57×62/.test(j.raison),
    description: 'un `.media-bouton` de 57 px de LARGE (62 px de haut) doit être signalé — il ne l\'était pas',
  },
  {
    // Media card UX (2026-11-30): the volume discs became a slide bar. Its declared floor is
    // 44 px of HEIGHT (`PLANCHERS_HAUTEUR`); a bar squeezed under it must be flagged.
    nom: 'barre de volume sous sa cible tactile (.media-vol-piste à 40 px)',
    html: gabaritFixture(`
      <div class="media-vol-piste" style="width:200px;height:40px;min-height:0;background:${CONTENEUR};"></div>
    `),
    attendu: (j) => !j.ok && /cible trop petite \(40 px < 44 px : media-vol-piste/.test(j.raison),
    description: 'a 40 px volume bar must be flagged against its own 44 px floor',
  },
  {
    // Counter-proof: a bar at its declared 44 px (both bars) is compliant, not "under 62 px".
    nom: 'barres de volume et de lecture à 44 px — conformes',
    html: gabaritFixture(`
      <div class="media-vol-piste" style="width:200px;height:44px;background:${CONTENEUR};"></div>
      <div class="media-seek-piste" style="width:200px;height:44px;background:${CONTENEUR};"></div>
    `),
    attendu: (j) => j.ok,
    description: 'two 44 px slide bars must be accepted',
  },
  {
    // Counter-proof: the 44 px bar floor did not loosen the 62 px one; a 44 px disc stays a fault.
    nom: 'disque à 44 px — toujours sous la cible tactile de 62 px',
    html: gabaritFixture(`
      <div class="bouton disque" style="width:62px;height:44px;background:${PRIMAIRE};"></div>
    `),
    attendu: (j) => !j.ok && /cible trop petite \(44 px < 62 px : bouton disque/.test(j.raison),
    description: 'a 44 px disc must still be flagged against the 62 px floor',
  },
  {
    // Ronde de correction 1 de la tâche 13, LE cas que son premier jet avait rendu muet :
    // `-webkit-line-clamp` avait été traité en désarmant la classe ENTIÈRE au lieu d'exempter des
    // sélecteurs nommés — tout élément clampé avalant du texte rendait `{ok: true}`. Cette
    // garantie-là ne bouge pas ; seul le SÉLECTEUR de la fixture change à la revue de la tâche 15,
    // `.pastille .pv` étant devenu une borne éditoriale nommée et mesurée (cf. `CLAMPS_VOULUS`).
    // Il fallait donc la reporter sur un clamp NON exempté, sinon la garantie disparaissait avec
    // elle — exactement l'erreur que la tâche 13 avait corrigée.
    nom: 'texte clampé HORS liste d\'exemption (.demain .v, clamp non déclaré)',
    html: gabaritFixture(`
      <div class="demain" style="width:133px;background:${CONTENEUR};color:${TEXTE};">
        <div class="v" style="font-size:13px;line-height:1.25;display:-webkit-box;
             -webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">
          29 et des passages nuageux en fin de journée avec un peu de vent
        </div>
      </div>
    `),
    attendu: (j) => !j.ok && /texte tronqué/.test(j.raison),
    description: 'un clamp NON exempté qui avale du texte reste une faute dure',
  },
  {
    // Revue tâche 15 (I3) : la contre-épreuve de l'exemption qu'on vient d'accorder. La pastille
    // doit être RAPPORTÉE comme bornée (`clampes`), jamais silencieusement acceptée — c'est cette
    // ligne d'impression qui remplace la faute dure, et sans elle l'exemption deviendrait
    // l'angle mort que la tâche 13 dénonçait à juste titre.
    nom: 'pastille du bandeau bornée à 2 lignes (.pastille .pv) — exemption nommée : acceptée MAIS rapportée',
    html: gabaritFixture(`
      <div class="pastille" style="width:133px;background:${CONTENEUR};color:${TEXTE};">
        <div class="pv" style="font-size:13px;line-height:1.25;display:-webkit-box;
             -webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">
          Meet-up Golf Innovation Auvergne 2026 | French Tech x CIC
        </div>
      </div>
    `),
    attendu: (j, r) => j.ok && r.clampes.some((c) => String(c.element).includes('pv')),
    description: 'le pire résumé réel des calendriers passe, et ressort dans `clampes` (imprimé à chaque exécution)',
  },
  {
    // Contre-épreuve de la précédente : la SEULE exemption nommée doit, elle, rester acceptée.
    nom: 'titre de carte média clampé à 2 lignes (.v.deux-lignes) — exemption nommée, doit passer',
    html: gabaritFixture(`
      <div class="media" style="width:279px;background:${CONTENEUR};color:${TEXTE};">
        <div class="v deux-lignes" style="font-size:15px;line-height:1.26;display:-webkit-box;
             -webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">
          Un titre de chanson beaucoup trop long pour tenir sur deux lignes, comme YouTube Music en produit tous les jours
        </div>
      </div>
    `),
    attendu: (j) => j.ok,
    description: 'la borne éditoriale documentée de la carte média reste acceptée',
  },
  {
    nom: 'bouton « Retour base » du mode ménage trop bas (.mode-action à 48 px)',
    html: gabaritFixture(`
      <div class="mode-bloc" style="display:flex;align-items:center;background:${CONTENEUR};color:${TEXTE};">
        <div style="flex:1;">Ménage</div>
        <div class="mode-action" style="height:48px;padding:0 16px;display:flex;align-items:center;
             background:${PRIMAIRE};color:${SUR_PRIMAIRE};">Retour base</div>
      </div>
    `),
    attendu: (j) => !j.ok && /cible trop petite/.test(j.raison),
    description: 'un `.mode-action` de 48 px doit être signalé',
  },
  {
    // Contre-épreuve indispensable (cf. brief) : l'écran de nuit (`rendreNuit`) est légitimement
    // très dépouillé — aucune cible tactile, un texte, parfois deux. Il ne doit JAMAIS être
    // confondu avec un écran de repli : il n'utilise jamais la classe `.cap`.
    nom: 'écran de nuit légitimement dépouillé (sans .cap) — ne doit pas être confondu avec une panne',
    html: gabaritFixture(`
      <div class="nuit" style="flex:1;display:flex;flex-direction:column;align-items:center;
           justify-content:center;background:${FOND};color:${TEXTE};">
        <div style="font-size:92px;">02:00</div>
      </div>
    `),
    attendu: (j) => j.ok,
    description: 'un écran sobre sans `.cap` (nuit) doit rester accepté',
  },
  {
    // Tâche 10, arbitrage du propriétaire (2026-08-03) : « 62 px comme tout le reste, AUCUNE
    // exemption » pour les étiquettes de réglage — le vérificateur doit rougir si elles reviennent
    // un jour à 40 px pour gagner de la hauteur. Cette fixture prouve que l'arbitrage est vraiment
    // OUTILLÉ, pas seulement écrit en commentaire dans `base.css`.
    nom: 'étiquette de réglage minuteur sous la cible tactile (.mn-etiquette à 40 px) — AUCUNE exemption',
    html: gabaritFixture(`
      <div class="mn-etiquette" style="height:40px;min-width:62px;background:${CONTENEUR};color:${TEXTE};">Pâtes</div>
    `),
    attendu: (j) => !j.ok && /cible trop petite \(40 px[^)]*mn-etiquette/.test(j.raison),
    description: `une .mn-etiquette de 40 px (< ${CIBLE_MIN_PX} px) doit être signalée, sans exception`,
  },
  {
    // Le jumeau du défaut historique des boutons média (largeur écrasée par `flex-shrink`,
    // invisible à un contrôle qui ne relève que la hauteur) — mais cette fois sur `.mn-bouton`
    // (pause/lecture/annuler d'un minuteur), qui déclare aussi un `min-width: 62px` dans `base.css`.
    nom: 'bouton de minuteur écrasé EN LARGEUR (.mn-bouton à 40 × 62)',
    html: gabaritFixture(`
      <div class="mn-bouton" style="width:40px;height:62px;background:${PRIMAIRE};color:${SUR_PRIMAIRE};"></div>
    `),
    attendu: (j) => !j.ok && /cible trop étroite[^)]*mn-bouton 40×62/.test(j.raison),
    description: 'un `.mn-bouton` de 40 px de LARGE (62 px de haut, min-width déclaré 62) doit être signalé',
  },
  {
    // Le bouton de clim de la voiture (tâche 9 bis) rejoint la liste des cibles mesurées en tâche
    // 10 : sans cette fixture, l'ajout de `.vt-bouton` au sélecteur ne serait qu'affirmé.
    nom: 'bouton de clim voiture sous la cible tactile (.vt-bouton à 50 px)',
    html: gabaritFixture(`
      <div class="vt-bouton" style="height:50px;background:${CONTENEUR};color:${TEXTE};">Lancer la clim</div>
    `),
    attendu: (j) => !j.ok && /cible trop petite \(50 px[^)]*vt-bouton/.test(j.raison),
    description: `un .vt-bouton de 50 px (< ${CIBLE_MIN_PX} px) doit être signalé`,
  },
];

export async function autoTest(nav) {
  console.log('Auto-test — preuve que le vérificateur détecte bien chaque classe de défaut :');
  const ctx = await nav.newContext({ viewport: { width: LARGEUR, height: HAUTEUR } });
  let echecs = 0;
  for (const f of FIXTURES) {
    const p = await ctx.newPage();
    await p.setContent(f.html);
    const r = await evaluerPage(p, PARAMS_ANALYSE);
    const jugement = jugerResultat(r);
    // Revue tâche 15 : le résultat BRUT est passé en second, pour qu'une fixture puisse exiger
    // plus qu'un verdict — typiquement « accepté ET rapporté dans `clampes` », la contre-épreuve
    // d'une exemption nommée. Sans ça, une exemption ne pourrait être vérifiée que par son
    // silence, ce qui est précisément ce qu'on lui reproche.
    const reussi = f.attendu(jugement, r);
    console.log(`  ${reussi ? '✓' : '✗'} ${f.nom} — ${f.description}`);
    console.log(`      résultat : ${jugement.ok ? 'accepté' : jugement.raison}`
      + `${r.clampes && r.clampes.length ? ` ; borné à 2 lignes (voulu) : ${r.clampes.map((c) => `« ${c.texte} »`).join(', ')}` : ''}`);
    if (!reussi) echecs++;
    await p.close();
  }
  await ctx.close();
  console.log('');
  if (echecs) {
    console.error(`${echecs} cas d'auto-test non détecté(s) comme attendu : le vérificateur a un angle mort.`);
    return 1;
  }
  console.log('Auto-test réussi : le vérificateur rougit sur chacune des six classes de défaut couvertes '
    + '(débordement, cible trop petite EN HAUTEUR, cible trop étroite EN LARGEUR — ajoutée à la revue de la '
    + 'tâche 15, c\'est l\'axe sur lequel agissait le défaut historique de `flex-shrink` —, contraste '
    + 'insuffisant, texte tronqué, écran de repli), et seulement sur elles : les fixtures « propre » '
    + 'et « nuit » (légitimement sobre) restent acceptées.');
  return 0;
}
