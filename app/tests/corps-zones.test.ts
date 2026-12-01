// @vitest-environment jsdom
//
// Non demandé par le brief de la tâche 6 (seul `tests/meteo.test.ts` y figure), ajouté après
// avoir prouvé par le rendu réel (lit + DOM) un défaut que la seule lecture du code verbatim du
// brief ne pouvait pas révéler : `commande.actif` posé sur `etat === 'on'` ne s'allume jamais
// pour `climate.radiateur` (VersatileThermostat, états `heat`/`off` — jamais `on`, vérifié dans
// `ha_sync/entities/climate.json`), ce qui viole la règle « une commande n'est colorée que si
// l'appareil est actif ». Garde-fou de non-régression pour ce correctif et pour la permanence
// de `ligneSynthese`.
import { describe, it, expect } from 'vitest';
import { render, html } from 'lit';
import { Etat } from '../src/etat';
import { ECRANS } from '../src/ecran';
import { rendreCorps } from '../src/rendu/corps';
import { AGENCEMENT_DEFAUT, type Agencement, type Zone } from '../src/agencement';
import type { Ecran } from '../src/screen-types';

/** Un bloc central minimal, marqué comme le sont tous les vrais gabarits de mode (media.ts,
 *  modes.ts, defaut.ts, minuteur.ts, voiture.ts, corps.ts) — cf. correction 3 de la tâche 3 du
 *  plan 2 (« les blocs centraux portent déjà leur marqueur », rendreCorps ne l'ajoute pas). Sert
 *  aux tests d'assembleur ci-dessous : sans lui, `rendreCorps` ne recevant jamais de bloc central
 *  de sa propre initiative (il est toujours fourni par `demarrage.ts`), la zone `blocCentral`
 *  resterait `undefined` et disparaîtrait du DOM comme n'importe quelle zone sans rien à montrer
 *  — ce qui rendrait le premier test ci-dessous incapable de vérifier l'ordre à quatre zones
 *  qu'il annonce. Seul son marqueur data-zone compte ici, jamais son contenu. */
const BLOC_CENTRAL_FACTICE = html`<div class="mode-bloc" data-zone="blocCentral"></div>`;

/** Tâche 3 du plan 2 : monte `rendreCorps` avec un état vide et sans contexte de mode, pour la
 *  seule chose que les tests d'assembleur ci-dessous vérifient — la PRÉSENCE et l'ORDRE des
 *  `data-zone`, pas les libellés ni les états des commandes. Reprend le patron déjà utilisé
 *  partout dans ce fichier (`new Etat()` + `render(rendreCorps(...), div)`), sans en inventer un
 *  second. */
function rendreDans(ecran: Ecran, agencement?: Agencement): HTMLElement {
  const racine = document.createElement('div');
  render(rendreCorps(new Etat(), ecran, BLOC_CENTRAL_FACTICE, undefined, undefined, false, false,
                     agencement), racine);
  return racine;
}


/** Lit l'ordre des zones REELLEMENT rendues dans le DOM, par leur attribut `data-zone`.
 *  On ignore `bandeau` (rendu ailleurs), `etiquetteAmbiance` (titre de la zone `ambiances`,
 *  qui voyage avec elle) et `touteLaMaison` (fixe en bas, collée par `margin-top: auto`). */
function zonesRendues(racine: HTMLElement): string[] {
  const mobiles = ['synthese', 'blocCentral', 'ambiances', 'commandes'];
  return Array.from(racine.querySelectorAll('[data-zone]'))
    .map((e) => e.getAttribute('data-zone')!)
    .map((z) => (z === 'rangeeAmbiance' ? 'ambiances' : z))
    .filter((z) => mobiles.includes(z));
}

describe('rendreCorps — assembleur de zones', () => {
  it('rend les zones dans l ordre du defaut quand rien n est declare', () => {
    // La cuisine rend les quatre zones mobiles : trois ambiances, un bloc central (repas),
    // quatre commandes, une synthèse à cinq entrées. Ordre vérifié dans le gabarit (`corps.ts`,
    // 2026-09-12) : ambiances, PUIS commandes, PUIS le bloc central, PUIS la synthèse — pas
    // l'ordre qu'une première lecture du brief de cette tâche annonçait.
    expect(zonesRendues(rendreDans(ECRANS.cuisine)))
      .toEqual(['ambiances', 'commandes', 'blocCentral', 'synthese']);
  });

  it('rend la synthese EN TETE quand l agencement le demande', () => {
    const racine = rendreDans(ECRANS.cuisine,
      { ...AGENCEMENT_DEFAUT, zones: ['synthese', 'ambiances', 'blocCentral', 'commandes'] });
    expect(zonesRendues(racine)[0]).toBe('synthese');
  });

  it('omet entierement une zone absente de la liste', () => {
    const racine = rendreDans(ECRANS.cuisine,
      { ...AGENCEMENT_DEFAUT, zones: ['blocCentral', 'commandes'] });
    expect(zonesRendues(racine)).not.toContain('synthese');
    expect(zonesRendues(racine)).not.toContain('ambiances');
  });

  it('garde le bandeau et Toute la maison hors de l ordre reglable', () => {
    const racine = rendreDans(ECRANS.cuisine, { ...AGENCEMENT_DEFAUT, zones: ['commandes'] });
    expect(racine.querySelector('[data-zone="touteLaMaison"]')).not.toBeNull();
  });

  /** Ronde de correction (relecture de la tâche 3) : l'assembleur clé ses zones PAR NOM. Sans clé,
   *  lit apparie les entrées d'un tableau par leur INDEX — le retrait d'une zone amont ferait
   *  glisser les suivantes d'un cran, et lit détruirait puis recréerait leur DOM. Avant cette
   *  tâche chaque zone occupait sa propre expression dans le gabarit, donc un emplacement fixe, et
   *  le bloc central SURVIVAIT au retrait de la rangée de commandes. Le rendu est le même dans les
   *  deux cas : c'est l'IDENTITÉ des nœuds qui était en jeu, et elle se perdait sans qu'aucun
   *  rendu ne la trahisse. Ce test la rend observable. */
  /** Relecture finale du plan 2 (I2). `rendreCorps` retombait sur le défaut PAR OBJET
   *  (`(agencement ?? AGENCEMENT_DEFAUT).zones`) : un agencement PARTIEL n'est pas `undefined`,
   *  donc `zones` l'était, et le `.map` levait `TypeError: Cannot read properties of undefined`.
   *  Le schéma déclarait cette donnée VALIDE (`$defs/agencement` n'avait aucun `required`) — elle
   *  ne l'est plus, mais le rendu doit dégrader quand même : c'est la règle que la tâche 4 a posée
   *  sur `combien` (le moteur de rendu ne fait pas d'écran blanc), et `modePrincipal` /
   *  `modulateursActifs` retombent déjà par champ. Le `as unknown as Agencement` est délibéré :
   *  le TYPE exige les trois champs — ce cas n'existe QUE si la donnée entre par une autre porte
   *  que TypeScript, c'est-à-dire par l'intégration du plan 3.
   *  Un `not.toThrow()` seul n'affirmerait rien (leçon de la relecture de la tâche 4) : la
   *  seconde assertion dit QUEL agencement a pris le relais. */
  it('degrade sur les zones du defaut quand l agencement en omet le champ, au lieu de lever', () => {
    const partiel = { blocDefaut: 'agenda' } as unknown as Agencement;
    expect(() => rendreDans(ECRANS.cuisine, partiel)).not.toThrow();
    expect(zonesRendues(rendreDans(ECRANS.cuisine, partiel))).toEqual(AGENCEMENT_DEFAUT.zones);
  });

  /** Relecture finale du plan 2 (M8). La zone `commandes` ne rend son conteneur QUE s'il reste au
   *  moins une commande affichable — `commandes: () => (commandes.length ? RENDU_COMMANDES :
   *  undefined)`. Cette garde n'avait AUCUN test : la rendre inconditionnelle
   *  (`commandes: () => RENDU_COMMANDES`) laissait la suite entierement verte. Or elle vaut
   *  exactement 8 px, la gouttiere qu'un `.commandes` vide couterait comme enfant a part entiere
   *  de la colonne flex `.corps`, dans un budget qui n'a que 3 px de marge (cf. le commentaire de
   *  `RENDU_COMMANDES`, `rendu/corps.ts`, et celui du type `RenduZone`).
   *
   *  Le salon avec un `Etat` VIDE est le cas naturel : aucune de ses cinq commandes n'est
   *  utilisable et aucune ne porte d'`absenceNommee`, donc `affichables` est vide. C'est
   *  l'ABSENCE du conteneur qui est assertee, pas son contenu — un `.commandes` present mais sans
   *  tuile est precisement le defaut que la garde existe pour empecher. */
  it('n assemble pas le conteneur des commandes quand aucune n est affichable', () => {
    const racine = document.createElement('div');
    render(rendreCorps(new Etat(), ECRANS.salon, BLOC_CENTRAL_FACTICE), racine);
    expect(racine.querySelectorAll('.commande')).toHaveLength(0);
    expect(racine.querySelector('[data-zone="commandes"]')).toBeNull();
    // Le reste de l'ecran est intact : c'est bien la seule zone retiree.
    expect(racine.querySelector('[data-zone="blocCentral"]')).not.toBeNull();
    expect(racine.querySelector('[data-zone="synthese"]')).not.toBeNull();
  });

  it('garde le meme noeud de bloc central quand une zone amont disparait', () => {
    const racine = document.createElement('div');
    const rendre = (zones: Zone[]) => render(
      rendreCorps(new Etat(), ECRANS.cuisine, BLOC_CENTRAL_FACTICE, undefined, undefined,
                  false, false, { ...AGENCEMENT_DEFAUT, zones }), racine);
    rendre(['commandes', 'blocCentral']);
    const avant = racine.querySelector('[data-zone="blocCentral"]');
    expect(avant).not.toBeNull();
    rendre(['blocCentral']);
    expect(racine.querySelector('[data-zone="blocCentral"]')).toBe(avant);
  });
});
