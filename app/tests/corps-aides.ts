/** Helpers shared by the `corps-*.test.ts` suites, moved out of `corps.test.ts` unchanged. */
import { Etat } from '../src/etat';
import { rendreCorps } from '../src/rendu/corps';
import type { ContexteModes } from '../src/modes';
import type { Ecran } from '../src/screen-types';
import type { CardType } from '../src/stack/types';

export const ev = (id: string, etat: string, attributes: Record<string, unknown> = {}) =>
  ({ entity_id: id, state: etat, attributes });

/** État où les cinq commandes déclarées au salon (`ECRANS.salon.commandes`, cf. `ecran.ts`) sont
 *  toutes utilisables — sert les tests de rangée de commandes (tâche 9) ci-dessous, qui ont
 *  besoin des cinq pour distinguer un filtrage par `ordreCommandes` (`modes.ts`) d'un simple
 *  manque de données (`Etat.estUtilisable`). */
export function etatSalonComplet(): Etat {
  const etat = new Etat();
  etat.appliquer(ev('light.lumiere_salon', 'off'));
  etat.appliquer(ev('climate.radiateur', 'off'));
  etat.appliquer(ev('lock.aqara_smart_lock_u200_lite', 'locked'));
  etat.appliquer(ev('cover.rideau_salon', 'closed'));
  etat.appliquer(ev('light.televiseur_ambilight', 'off'));
  return etat;
}

/** Tâche 9 : contexte neutre — aucun mode ni modulateur actif, `modePrincipal` y retombe sur
 *  `defaut` et `ordreCommandes` laisse les commandes dans leur ordre déclaré (4, la coupe par
 *  défaut). Point de départ commun à tous les tests de rangées ci-dessous, chacun n'y changeant
 *  que le champ qu'il exerce (`{ ...CTX_CALME, … }`). */
export const CTX_CALME: ContexteModes = {
  alerte: false, ecranAllume: false, sourceJoue: false,
  ouvrantOuvertDepuisMs: 0, chauffageEnMarche: false, ilPleut: false, serrureDeverrouillee: false,
  temperatureExterieure: 18, soleilLeve: true, modeInvites: false,
  // Tâche 7 alimentera ce champ pour de bon (branchement de `listerMinuteurs`) ; ici, contexte
  // neutre, donc au repos.
  minuteurEnCours: false,
  // Tâche 6 (2026-08-17) : contexte neutre, aucune recette réduite dans ce fichier.
  recetteEnCours: false,
  // Tâche 9 bis / 14 : contexte neutre, aucune pièce de ce fichier ne déclare de bloc par défaut.
  blocDefaut: undefined,
};

/** Le contexte du SALON tel que `demarrage.ts` le construit vraiment depuis le 2026-08-29 : cette
 *  pièce ne déclare plus aucune ambiance, elle a donc quatre places de commandes dans tous ses
 *  modes (cf. `rangeeAmbiance`, `modes.ts`). `CTX_CALME` reste le contexte d'une pièce qui GARDE
 *  sa rangée — c'est celui de la cuisine et du bureau, et le comportement d'avant cette date. */
export const CTX_SALON: ContexteModes = { ...CTX_CALME, rangeeAmbiance: false };


/** The body under the stack's head card `head` (card-stack task 6): the budget and the controls'
 *  promotions follow the head card, no longer a mode read from the context. */
export const corpsSous = (etat: Etat, piece: Ecran, ctx: ContexteModes, head: CardType | null) =>
  rendreCorps(etat, piece, undefined, ctx, undefined, false, false, undefined, head);
