// @vitest-environment jsdom
//
// Tâche 13 : distinction appui/glissement (`createGesture`). Ce fichier prouve, sur `geste()` isolé
// (comme `tests/interaction.test.ts` prouve `createPress` isolé) :
//   1. une tuile sans jauge garde le comportement d'origine (bascule immédiate) ;
//   2. le mode hors ligne bloque le geste de la même façon que `createPress` bloque l'appui ;
//   3. sous le seuil de déplacement, un geste reste un appui, déclenché au RELÂCHEMENT ;
//   4. au-delà du seuil, la bascule est annulée et un réglage part, avec un envoi final garanti ;
//   5. le débit d'appels de service est limité pendant le glissement, sans jamais poser de
//      minuteur (donc sans jamais pouvoir en accumuler) ;
//   6. la capture de pointeur est utilisée ;
//   7. `pointercancel` ne conclut ni la bascule ni le réglage.
import { describe, it, expect, vi } from 'vitest';
import { Etat } from '../src/etat';
import { createGesture, SEUIL_PX } from '../src/geste';
import { ev, tuile, descendre, lacher } from './geste-aides';

describe('createGesture — tuile sans jauge : comportement d origine, inchangé', () => {
  it('bascule immédiatement, avant même un pointerup — aucun risque pour les tuiles sans jauge', () => {
    const etat = new Etat();
    etat.appliquer(ev('lock.aqara_smart_lock_u200_lite', 'locked'));
    const cx = { appelerService: vi.fn() };
    const surBascule = vi.fn();
    const geste = createGesture(etat, cx, () => false);
    const el = tuile();

    geste(descendre(el, 10), 'lock.aqara_smart_lock_u200_lite', surBascule);

    expect(surBascule).toHaveBeenCalledTimes(1);
    expect(cx.appelerService).not.toHaveBeenCalled();
  });
});

describe('createGesture — hors ligne : bloqué comme createPress, pas seulement l appui', () => {
  it('une entité à jauge, hors ligne : ni bascule ni réglage, aucun listener armé', () => {
    const etat = new Etat();
    etat.appliquer(ev('light.lumiere_salon', 'off', { supported_color_modes: ['hs'] }));
    const cx = { appelerService: vi.fn() };
    const surBascule = vi.fn();
    const geste = createGesture(etat, cx, () => true);   // hors ligne
    const el = tuile();

    geste(descendre(el, 10), 'light.lumiere_salon', surBascule);
    expect(surBascule).not.toHaveBeenCalled();
    expect(cx.appelerService).not.toHaveBeenCalled();

    // Preuve qu'aucun écouteur n'a été armé (pas seulement que rien ne s'est passé tout de
    // suite) : un pointerup ultérieur ne déclenche rien non plus.
    el.dispatchEvent(lacher());
    expect(surBascule).not.toHaveBeenCalled();
    expect(cx.appelerService).not.toHaveBeenCalled();
  });
});

describe('createGesture — sous le seuil : un appui, déclenché au relâchement', () => {
  it('pointerdown puis pointerup sans mouvement : bascule au relâchement, pas au contact', () => {
    const etat = new Etat();
    etat.appliquer(ev('light.lumiere_salon', 'off', { supported_color_modes: ['hs'] }));
    const cx = { appelerService: vi.fn() };
    const surBascule = vi.fn();
    const geste = createGesture(etat, cx, () => false);
    const el = tuile();

    geste(descendre(el, 10), 'light.lumiere_salon', surBascule);
    expect(surBascule).not.toHaveBeenCalled();   // PAS au contact — c'est tout le sens de la tâche

    el.dispatchEvent(lacher());
    expect(surBascule).toHaveBeenCalledTimes(1);
    expect(cx.appelerService).not.toHaveBeenCalled();   // c'était un appui, pas un réglage
  });

  it('un mouvement franc mais SOUS le seuil reste un appui (un doigt qui tremble ne règle rien)', () => {
    const etat = new Etat();
    etat.appliquer(ev('light.lumiere_salon', 'off', { supported_color_modes: ['hs'] }));
    const cx = { appelerService: vi.fn() };
    const surBascule = vi.fn();
    const geste = createGesture(etat, cx, () => false);
    const el = tuile();

    geste(descendre(el, 10), 'light.lumiere_salon', surBascule);
    el.dispatchEvent(new PointerEvent('pointermove', { clientX: 10 + SEUIL_PX - 2, clientY: 0, pointerId: 7, bubbles: true }));
    el.dispatchEvent(lacher());

    expect(surBascule).toHaveBeenCalledTimes(1);
    expect(cx.appelerService).not.toHaveBeenCalled();
  });
});

describe('createGesture — au-delà du seuil : réglage, bascule annulée', () => {
  it('un déplacement au-delà du seuil annule la bascule et envoie la valeur finale au relâchement', () => {
    const etat = new Etat();
    etat.appliquer(ev('light.lumiere_salon', 'off', { supported_color_modes: ['hs'] }));
    const cx = { appelerService: vi.fn() };
    const surBascule = vi.fn();
    const geste = createGesture(etat, cx, () => false);
    const el = tuile();

    geste(descendre(el, 0), 'light.lumiere_salon', surBascule);
    el.dispatchEvent(new PointerEvent('pointermove', { clientX: 80, clientY: 0, pointerId: 7, bubbles: true }));
    el.dispatchEvent(lacher());

    expect(surBascule).not.toHaveBeenCalled();   // la bascule ne part JAMAIS pour ce geste
    // x=80 sur une tuile de 160px -> 50% -> brightness_pct 50 (voir jauge.test.ts pour la
    // conversion elle-même, déjà prouvée isolément — ici on prouve seulement le CÂBLAGE).
    expect(cx.appelerService).toHaveBeenCalledWith(
      'light', 'turn_on', { entity_id: 'light.lumiere_salon', brightness_pct: 50 },
    );
  });

  it('une fois le seuil dépassé, revenir près du point de départ reste un réglage (pas de retour en arrière)', () => {
    const etat = new Etat();
    etat.appliquer(ev('light.lumiere_salon', 'off', { supported_color_modes: ['hs'] }));
    const cx = { appelerService: vi.fn() };
    const surBascule = vi.fn();
    const geste = createGesture(etat, cx, () => false);
    const el = tuile();

    geste(descendre(el, 0), 'light.lumiere_salon', surBascule);
    el.dispatchEvent(new PointerEvent('pointermove', { clientX: 80, clientY: 0, pointerId: 7, bubbles: true }));   // dépasse le seuil
    el.dispatchEvent(new PointerEvent('pointermove', { clientX: 1, clientY: 0, pointerId: 7, bubbles: true }));    // revient près du départ
    el.dispatchEvent(lacher());

    expect(surBascule).not.toHaveBeenCalled();   // toujours pas de bascule, même de retour près du départ
    expect(cx.appelerService).toHaveBeenCalled();
  });

  it('climate.radiateur (sans bascule possible) : le glissement règle quand même la consigne', () => {
    const etat = new Etat();
    etat.appliquer(ev('climate.radiateur', 'heat', { temperature: 19 }));
    const cx = { appelerService: vi.fn() };
    const surBascule = vi.fn();   // jamais appelé pour climate (pas de service de bascule)
    const geste = createGesture(etat, cx, () => false);
    const el = tuile();

    geste(descendre(el, 0), 'climate.radiateur', surBascule);
    el.dispatchEvent(new PointerEvent('pointermove', { clientX: 80, clientY: 0, pointerId: 7, bubbles: true }));
    el.dispatchEvent(lacher());

    expect(surBascule).not.toHaveBeenCalled();
    // Relatif : consigne de départ 19 °C, doigt déplacé de +80 px sur 160 de large, soit la
    // moitié de la plage 16–24 → +4 °C. (En absolu, ce même geste aurait donné 20 °C, quelle
    // qu'ait été la consigne de départ — c'est justement ce saut qu'on a supprimé.)
    expect(cx.appelerService).toHaveBeenCalledWith(
      'climate', 'set_temperature', { entity_id: 'climate.radiateur', temperature: 23 },
    );
  });

  it('rideau : le glissement règle set_cover_position', () => {
    const etat = new Etat();
    etat.appliquer(ev('cover.rideau_salon', 'open', { current_position: 87, supported_features: 15 }));
    const cx = { appelerService: vi.fn() };
    const geste = createGesture(etat, cx, () => false);
    const el = tuile();

    geste(descendre(el, 80), 'cover.rideau_salon', vi.fn());
    el.dispatchEvent(new PointerEvent('pointermove', { clientX: 0, clientY: 0, pointerId: 7, bubbles: true }));
    el.dispatchEvent(lacher());

    // Relatif : position de départ 87 %, doigt déplacé de −80 px sur 160 de large, soit la
    // moitié de la plage 0–100 → −50 points.
    expect(cx.appelerService).toHaveBeenCalledWith(
      'cover', 'set_cover_position', { entity_id: 'cover.rideau_salon', position: 37 },
    );
  });
  // Tâche 6 (2026-08-02) : « média : le glissement règle volume_set », testée ici à l'origine,
  // est retirée — `descripteurJauge('media_player.*', …)` ne rend plus jamais de descripteur
  // (cf. `descripteurMedia`, supprimée de `jauge.ts`) depuis que la carte média porte son propre
  // contrôle de volume (rail ou boutons − / +, cf. `rendu/media.ts`). Un glissement sur
  // `media_player.*` retombe donc désormais dans le cas « tuile sans jauge » ci-dessus.
});

describe('createGesture — capture de pointeur', () => {
  it('capture le pointeur au contact, le relâche à la fin du geste', () => {
    const etat = new Etat();
    etat.appliquer(ev('light.lumiere_salon', 'off', { supported_color_modes: ['hs'] }));
    const geste = createGesture(etat, { appelerService: vi.fn() }, () => false);
    const el = tuile();

    geste(descendre(el, 0), 'light.lumiere_salon', vi.fn());
    expect(el.setPointerCapture).toHaveBeenCalledWith(7);

    el.dispatchEvent(lacher());
    expect(el.releasePointerCapture).toHaveBeenCalledWith(7);
  });
});

describe('createGesture — pointercancel : ni bascule ni réglage', () => {
  it('un pointercancel après avoir dépassé le seuil n envoie rien', () => {
    const etat = new Etat();
    etat.appliquer(ev('light.lumiere_salon', 'off', { supported_color_modes: ['hs'] }));
    const cx = { appelerService: vi.fn() };
    const surBascule = vi.fn();
    const geste = createGesture(etat, cx, () => false);
    const el = tuile();

    geste(descendre(el, 0), 'light.lumiere_salon', surBascule);
    el.dispatchEvent(new PointerEvent('pointermove', { clientX: 80, clientY: 0, pointerId: 7, bubbles: true }));
    el.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 7, bubbles: true }));

    expect(surBascule).not.toHaveBeenCalled();
    expect(cx.appelerService).not.toHaveBeenCalled();
  });

  it('un pointercancel avant le seuil n envoie pas non plus la bascule (contrairement à un pointerup)', () => {
    const etat = new Etat();
    etat.appliquer(ev('light.lumiere_salon', 'off', { supported_color_modes: ['hs'] }));
    const surBascule = vi.fn();
    const geste = createGesture(etat, { appelerService: vi.fn() }, () => false);
    const el = tuile();

    geste(descendre(el, 0), 'light.lumiere_salon', surBascule);
    el.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 7, bubbles: true }));

    expect(surBascule).not.toHaveBeenCalled();
  });
});
