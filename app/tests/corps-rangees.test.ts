// @vitest-environment jsdom
//
// Non demandé par le brief de la tâche 6 (seul `tests/meteo.test.ts` y figure), ajouté après
// avoir prouvé par le rendu réel (lit + DOM) un défaut que la seule lecture du code verbatim du
// brief ne pouvait pas révéler : `commande.actif` posé sur `etat === 'on'` ne s'allume jamais
// pour `climate.radiateur` (VersatileThermostat, états `heat`/`off` — jamais `on`, vérifié dans
// `ha_sync/entities/climate.json`), ce qui viole la règle « une commande n'est colorée que si
// l'appareil est actif ». Garde-fou de non-régression pour ce correctif et pour la permanence
// de `ligneSynthese`.
import { describe, it, expect, beforeEach } from 'vitest';
import { render, html } from 'lit';
import { Etat } from '../src/etat';
import { ECRANS } from '../src/ecran';
import { rendreCorps } from '../src/rendu/corps';
import type { ContexteModes } from '../src/modes';
import type { CardType } from '../src/stack/types';
import { ev, etatSalonComplet, CTX_CALME, CTX_SALON, corpsSous } from './corps-aides';

let hote: HTMLElement;
beforeEach(() => { hote = document.createElement('div'); document.body.appendChild(hote); });


// Tâche 9 : `rendreCorps` ne décide plus lui-même de la rangée de commandes — c'est
// `ordreCommandes` (`modes.ts`) qui tranche combien (2 ou 4) et dans quel ordre, selon le
// `ContexteModes` reçu. Sans `ctx`, comportement d'avant (toutes les commandes utilisables, dans
// leur ordre déclaré) : c'est ce qui laisse les tests ci-dessus verts sans y toucher.
describe('rangées de commandes selon le mode', () => {
  /** Places taken in the grid: a tall tile (`.haute`) spans two. */
  const places = (el: HTMLElement) =>
    el.querySelectorAll('.commande').length + el.querySelectorAll('.commande.haute').length;

  // 2026-10-11: the door is tall (`Bouton.haute`) — three tiles fill the four places.
  it('fills the four places in the default mode, the tall door taking two', () => {
    const etat = etatSalonComplet();     // fabrique déjà présente dans ce fichier
    render(rendreCorps(etat, ECRANS.salon, undefined, CTX_SALON), hote);
    expect(places(hote)).toBe(4);
    expect(Array.from(hote.querySelectorAll('.commande.haute .t')).map((e) => e.textContent))
      .toEqual(['Porte']);
  });

  // 2026-08-29: the living room kept its four controls in media mode, paid by the Ambiance row
  // it gave up. 2026-10-24: the redesigned media card (264 px, `blocCarte`) costs more than that
  // row gave back — the budget's arrangement reduces the synthèse and keeps ONE row, two places,
  // which the two pins of the living room take (`epingler`, `modes.ts`).
  it('en mode média, le salon garde une rangée : ses deux épingles', () => {
    const etat = etatSalonComplet();
    render(corpsSous(etat, ECRANS.salon, CTX_SALON, 'media'), hote);
    expect(places(hote)).toBe(2);
    expect(Array.from(hote.querySelectorAll('.commande .t')).map((e) => e.textContent))
      .toEqual(['Porte', 'Rideau']);
  });

  it('une pièce qui garde sa rangée Ambiance retombe à deux commandes en mode média', () => {
    const etat = new Etat();
    for (const [id, v, attrs] of [
      ['light.hotte', 'off', {}],
      ['cover.rideau_cuisine', 'closed', { current_position: 0 }],
      ['todo.home_stock_shopping', '5', {}],
      ['sensor.home_stock_next_meal', '2', {}],
    ] as const) etat.appliquer(ev(id, v, attrs));
    render(corpsSous(etat, ECRANS.cuisine, CTX_CALME, 'media'), hote);
    expect(hote.querySelectorAll('.commande').length).toBe(2);
  });

  it('n\'affiche jamais Ambilight hors du mode cinéma', () => {
    const etat = etatSalonComplet();
    render(rendreCorps(etat, ECRANS.salon, undefined, CTX_SALON), hote);
    const libelles = Array.from(hote.querySelectorAll('.commande .t')).map((e) => e.textContent);
    expect(libelles).not.toContain('Ambilight');
  });

  // 2026-10-24: on two places (the media card's budget, see above) the two pins win and
  // Ambilight gives way — `epingler` lets pinned tiles take the LAST places, and there are only
  // two.
  it('en mode cinéma au salon, les deux épingles prennent les deux places', () => {
    const etat = etatSalonComplet();
    render(corpsSous(etat, ECRANS.salon, CTX_SALON, 'cinema'), hote);
    const libelles = Array.from(hote.querySelectorAll('.commande .t')).map((e) => e.textContent);
    expect(libelles).toEqual(['Porte', 'Rideau']);
  });

  // Épinglage de la porte (2026-08-04) vérifié sur le rendu réel, pas seulement sur l'ordre :
  // c'est une tuile PEINTE que le propriétaire attend au salon, dans tous les modes du jour, et
  // sans rangée supplémentaire (le nombre de tuiles ne bouge pas d'un mode à l'autre).
  it('la porte ET le rideau sont peints dans tous les modes du jour, sans rangée en plus', () => {
    const modes: Array<[string, ContexteModes, CardType | null]> = [
      ['courant', CTX_SALON, null],
      ['média', CTX_SALON, 'media'],
      ['cinéma', CTX_SALON, 'cinema'],
      ['voiture', { ...CTX_SALON, blocDefaut: 'voiture' as const }, null],
      ['ménage', CTX_SALON, 'aspirateur'],
      ['chaleur', { ...CTX_SALON, temperatureExterieure: 35 }, null],
    ];
    for (const [nom, ctx, head] of modes) {
      const etat = etatSalonComplet();
      render(corpsSous(etat, ECRANS.salon, ctx, head), hote);
      const libelles = Array.from(hote.querySelectorAll('.commande .t')).map((e) => e.textContent);
      expect(libelles, nom).toContain('Porte');
      // Sous chaleur, la même tuile s'appelle « Fermer » : c'est la consigne du jour, pas un objet.
      expect(libelles.includes('Rideau') || libelles.includes('Fermer'), nom).toBe(true);
      // Four places in every mode but the ones that show a card: the ambiance row given back to
      // the budget buys them (the tall door takes two). A card leaves one row (`arrangement`,
      // `screen-budget.ts`), where the door is a normal tile.
      expect(places(hote), nom).toBe(head !== null ? 2 : 4);
    }
  });

  it('rend le bloc central fourni, jamais de bloc .prevision (disparu à la tâche 14)', () => {
    const etat = etatSalonComplet();
    render(rendreCorps(etat, ECRANS.salon, html`<div class="faux-bloc"></div>`, CTX_CALME), hote);
    expect(hote.querySelector('.prevision')).toBeNull();
    expect(hote.querySelector('.faux-bloc')).not.toBeNull();
  });

  it('sans contexte, garde le comportement d\'avant : toutes les commandes utilisables', () => {
    const etat = etatSalonComplet();
    render(rendreCorps(etat, ECRANS.salon), hote);
    expect(hote.querySelectorAll('.commande').length).toBe(5);
  });

  it('le mode invités masque les écarts perso, jamais la porte', () => {
    const etat = etatSalonComplet();
    etat.appliquer({ entity_id: 'lock.aqara_smart_lock_u200_lite', state: 'unlocked', attributes: {} });
    etat.appliquer({ entity_id: 'sensor.peugeot_e208_batterie_niveau', state: '21', attributes: {} });
    etat.appliquer({ entity_id: 'todo.maintenance', state: '4', attributes: {} });
    render(rendreCorps(etat, ECRANS.salon, undefined,
                       { ...CTX_CALME, modeInvites: true }), hote);
    const ecart = hote.querySelector('.synthese .ecart')!.textContent!;
    expect(ecart).toContain('porte déverrouillée');
    expect(ecart).not.toContain('voiture');
    expect(ecart).not.toContain('entretien');
  });

  it('sans le mode invités, tous les écarts sont affichés', () => {
    const etat = etatSalonComplet();
    etat.appliquer({ entity_id: 'sensor.peugeot_e208_batterie_niveau', state: '21', attributes: {} });
    render(rendreCorps(etat, ECRANS.salon, undefined, CTX_CALME), hote);
    expect(hote.querySelector('.synthese .ecart')!.textContent).toContain('voiture');
  });
});

/** 2026-08-29 : le salon abandonne sa rangée « Ambiance » pour financer ses quatre commandes
 *  permanentes. Le retrait doit être COMPLET — étiquette comprise. `.corps` est une colonne flex
 *  à gouttière de 8 px : un `.groupe` vide n'aurait aucune hauteur propre mais resterait un
 *  enfant, donc une gouttière de plus que rien ne comble ; et une étiquette « Ambiance » sans
 *  rangée sous elle serait un titre orphelin. Même raisonnement, et même remède, que la rangée de
 *  commandes du mode minuteur (cf. le commentaire de `.commandes`, `rendu/corps.ts`). */
describe('rangée Ambiance — absente quand la pièce n\'en déclare aucune', () => {
  it('ni étiquette ni groupe pour le salon', () => {
    const div = document.createElement('div');
    render(rendreCorps(etatSalonComplet(), ECRANS.salon), div);
    expect(div.querySelector('.groupe')).toBeNull();
    expect(Array.from(div.querySelectorAll('.etiquette')).map((e) => e.textContent))
      .not.toContain('Ambiance');
  });

  it('le reste de l\'écran est intact : commandes, synthèse et « Toute la maison »', () => {
    const div = document.createElement('div');
    render(rendreCorps(etatSalonComplet(), ECRANS.salon), div);
    expect(div.querySelector('.commandes')).not.toBeNull();
    expect(div.querySelector('.synthese')).not.toBeNull();
    expect(div.querySelector('.xl')?.textContent).toContain('Toute la maison');
  });

  // Le cas limite qui décide entre « pas d'ambiance » et « rien à rendre » : une pièce sans
  // ambiance DÉCLARÉE mais à qui `demarrage.ts` passe la tuile minuteur garde bien sa rangée.
  // Aucune pièce n'est dans ce cas aujourd'hui — c'est justement pourquoi il se teste ici plutôt
  // que de se découvrir un jour à l'écran.
  it('une tuile minuteur seule suffit à garder la rangée', () => {
    const div = document.createElement('div');
    const tuile = () => html`<div class="ambiance" data-minuteur-entree>Minuteur</div>`;
    render(rendreCorps(etatSalonComplet(), ECRANS.salon, undefined, undefined, tuile), div);
    const groupe = div.querySelector<HTMLElement>('.groupe')!;
    expect(groupe).not.toBeNull();
    expect(groupe.style.getPropertyValue('--ambiances')).toBe('1');
  });
});

describe('rangée Ambiance — 4e tuile', () => {
  it('publie le nombre de tuiles pour la grille', () => {
    const etat = new Etat();
    const div = document.createElement('div');
    render(rendreCorps(etat, ECRANS.cuisine), div);
    const groupe = div.querySelector<HTMLElement>('.groupe')!;
    expect(groupe.style.getPropertyValue('--ambiances')).toBe('3');
  });

  it('ajoute la tuile fournie et l\'inclut dans le compte', () => {
    const etat = new Etat();
    const div = document.createElement('div');
    const tuile = () => html`<div class="ambiance" data-minuteur-entree>Minuteur</div>`;
    render(
      rendreCorps(etat, ECRANS.cuisine, undefined, undefined, tuile),
      div,
    );
    const groupe = div.querySelector<HTMLElement>('.groupe')!;
    expect(groupe.style.getPropertyValue('--ambiances')).toBe('4');
    expect(groupe.querySelectorAll('.ambiance')).toHaveLength(4);
    expect(div.querySelector('[data-minuteur-entree]')).not.toBeNull();
  });
});
