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
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render } from 'lit';
import { Etat } from '../src/etat';
import { ECRANS } from '../src/ecran';
import { rendreCorps } from '../src/rendu/corps';
import { ev } from './corps-aides';

let hote: HTMLElement;
beforeEach(() => { hote = document.createElement('div'); document.body.appendChild(hote); });


// Tâche 13 : jauges à glissement. Ces tests ne dispatchent aucun événement pointeur (couvert par
// `tests/geste.test.ts`, isolé) — ils prouvent seulement le RENDU : la classe `jauge` et la
// variable `--jauge` posées sur la bonne tuile, avec la bonne valeur, jamais sur une tuile qui ne
// supporte pas le réglage.
describe('jauges a glissement — rendu (tache 13)', () => {
  it('la commande Lumieres (light.*, allumee) porte la classe jauge et la fraction --jauge', () => {
    const etat = new Etat();
    etat.appliquer(ev('light.lumiere_salon', 'on', { brightness: 128, supported_color_modes: ['hs'] }));
    const div = document.createElement('div');
    render(rendreCorps(etat, ECRANS.salon), div);
    const lumieres = Array.from(div.querySelectorAll('.commande'))
      .find((c) => c.textContent?.includes('Lumières'))!;
    expect(lumieres.className).toContain('jauge');
    const style = lumieres.getAttribute('style') ?? '';
    // Fraction rapportée à la plage RÉGLABLE (1–100), pas à 0–100 : la borne basse est à 1 %
    // depuis qu'un `brightness_pct: 0` s'est révélé éteindre la lampe pendant un glissement.
    const pct = Math.round((128 / 255) * 100);
    expect(style).toContain(`--jauge:${(pct - 1) / 99}`);
  });

  it('la commande Chauffage (climate.radiateur, consigne exploitable) porte la classe jauge', () => {
    const etat = new Etat();
    etat.appliquer(ev('climate.radiateur', 'heat', { temperature: 21 }));
    etat.appliquer(ev('light.lumiere_salon', 'off', { supported_color_modes: ['hs'] }));
    const div = document.createElement('div');
    render(rendreCorps(etat, ECRANS.salon), div);
    const chauffage = Array.from(div.querySelectorAll('.commande'))
      .find((c) => c.textContent?.includes('Chauffage'))!;
    expect(chauffage.className).toContain('jauge');
  });

  // Règle 4 du brief : une entité qui ne supporte pas le réglage (ici, `climate.radiateur` sans
  // attribut `temperature` exploitable) ne doit afficher aucune jauge.
  it('une commande sans consigne exploitable ne porte jamais la classe jauge', () => {
    const etat = new Etat();
    etat.appliquer(ev('climate.radiateur', 'heat', {}));   // pas de `temperature`
    const div = document.createElement('div');
    render(rendreCorps(etat, ECRANS.salon), div);
    const chauffage = Array.from(div.querySelectorAll('.commande'))
      .find((c) => c.textContent?.includes('Chauffage'))!;
    expect(chauffage.className).not.toContain('jauge');
  });

  // Revue tâche 16 — chauffage à l'arrêt : jauge alignée sur la règle des lumières (`jauge.ts`,
  // `descripteurLumiere`) : une lumière ÉTEINTE se montre VIDE plutôt que de mentir sur un niveau
  // qu'elle n'a plus. Capture réelle du salon/bureau : la tuile « Chauffage — Éteint » portait une
  // barre olive à moitié pleine — la jauge continuait de montrer la consigne comme si le radiateur
  // chauffait déjà à ce niveau. `d.valeur` (donc l'interaction, `geste.ts`) reste la vraie consigne
  // (cf. commentaire de `descripteurChauffage`, `jauge.ts`) : seul le REMPLISSAGE affiché change.
  it('chauffage a l arret : jauge vide (alignee sur la regle des lumieres), meme avec une consigne', () => {
    const etat = new Etat();
    etat.appliquer(ev('climate.radiateur', 'off', { temperature: 21 }));
    const div = document.createElement('div');
    render(rendreCorps(etat, ECRANS.salon), div);
    const chauffage = Array.from(div.querySelectorAll('.commande'))
      .find((c) => c.textContent?.includes('Chauffage'))!;
    // La classe reste : la tuile est toujours réglable au doigt même à l'arrêt (`descripteurJauge`
    // rend un descripteur non nul), seul son remplissage visuel change.
    expect(chauffage.className).toContain('jauge');
    expect(chauffage.getAttribute('style')).toContain('--jauge:0');
  });

  it('chauffage en chauffe : la jauge montre bien la consigne (contre-epreuve du test precedent)', () => {
    const etat = new Etat();
    etat.appliquer(ev('climate.radiateur', 'heat', { temperature: 21 }));
    const div = document.createElement('div');
    render(rendreCorps(etat, ECRANS.salon), div);
    const chauffage = Array.from(div.querySelectorAll('.commande'))
      .find((c) => c.textContent?.includes('Chauffage'))!;
    const style = chauffage.getAttribute('style') ?? '';
    // (21 - 16) / (24 - 16) = 0.625, cf. `descripteurChauffage` (`jauge.ts`). Comparaison
    // stricte de la valeur entière, jamais `toContain('--jauge:0.625')` seul : ce test existe
    // pour distinguer une jauge PLEINE d'une jauge VIDE, et « --jauge:0 » est un préfixe littéral
    // de « --jauge:0.625 » — un `not.toContain('--jauge:0')` naïf rougirait ici à tort.
    expect(style).toMatch(/--jauge:0\.625(?:[^0-9]|$)/);
  });
});

// Revue tâche 16 — DÉFAUT VISIBLE À L'ÉCRAN : capture réelle de la tablette du salon, `lock.` et
// `cover.` retombaient sur `return e.etat` dans `etiquette()` (`rendu/corps.ts`) — l'état HA brut,
// en anglais (« locked », « closed »…), affiché tel quel sur un mur où « français partout, à
// l'écran compris » est une contrainte du projet depuis la tâche 8/9 pour `climate.`, jamais
// étendue à `lock.`/`cover.` quand la tâche 5 les a ajoutés bien plus tard.
//
// PROUVÉ ROUGE avant correction (voir rapport de tâche 16 pour la sortie complète de
// `npx vitest run tests/corps.test.ts` sur le code d'avant ce correctif) : chacun des cas
// ci-dessous affichait l'état brut anglais (ou, pour le cas « état inconnu », le jeton fantaisiste
// injecté tel quel) au lieu du libellé français attendu.
describe('etiquette des commandes serrure et rideau — francais partout, jamais un jeton anglais brut', () => {
  type Cas = [entite: string, etatBrut: string, attributs: Record<string, unknown> | undefined, attendu: string];
  const cas: Cas[] = [
    ['lock.aqara_smart_lock_u200_lite', 'locked', undefined, 'Verrouillée'],
    ['lock.aqara_smart_lock_u200_lite', 'unlocked', undefined, 'Déverrouillée'],
    ['lock.aqara_smart_lock_u200_lite', 'locking', undefined, 'Verrouille…'],
    ['lock.aqara_smart_lock_u200_lite', 'unlocking', undefined, 'Déverrouille…'],
    ['lock.aqara_smart_lock_u200_lite', 'jammed', undefined, 'Bloquée'],
    ['lock.aqara_smart_lock_u200_lite', 'open', undefined, 'Ouverte'],
    ['lock.aqara_smart_lock_u200_lite', 'opening', undefined, 'Ouverture…'],
    // État jamais documenté par HA pour ce domaine : ne devine jamais, n'affiche jamais le jeton
    // brut ni un blanc — cf. `ETAT_INCONNU` (`rendu/corps.ts`).
    ['lock.aqara_smart_lock_u200_lite', 'un-jeton-jamais-vu', undefined, 'État inconnu'],
    ['cover.rideau_salon', 'closed', undefined, 'Fermé'],
    ['cover.rideau_salon', 'opening', undefined, 'Ouverture…'],
    ['cover.rideau_salon', 'closing', undefined, 'Fermeture…'],
    // Rideau ouvert à 100 % : le pourcentage n'ajoute rien, simple « Ouvert ».
    ['cover.rideau_salon', 'open', { current_position: 100 }, 'Ouvert'],
    // Rideau à moitié ouvert : « Ouvert 42 % », pas juste « Ouvert » (le brief : « un rideau à
    // moitié ouvert mérite mieux que "Ouvert" ») — même attribut que `descripteurRideau` (jauge.ts).
    ['cover.rideau_salon', 'open', { current_position: 42 }, 'Ouvert 42\u00a0%'],
    // `current_position` absent (volet sans SET_POSITION) : pas de pourcentage à inventer.
    ['cover.rideau_salon', 'open', {}, 'Ouvert'],
    ['cover.rideau_salon', 'un-jeton-jamais-vu', undefined, 'État inconnu'],
  ];

  it.each(cas)('%s en "%s" affiche "%s"', (entite, etatBrut, attributs, attendu) => {
    const etat = new Etat();
    etat.appliquer(ev(entite, etatBrut, attributs ?? {}));
    const div = document.createElement('div');
    render(rendreCorps(etat, ECRANS.salon), div);
    const libelleCible = entite.startsWith('lock.') ? 'Porte' : 'Rideau';
    const tuile = Array.from(div.querySelectorAll('.commande'))
      .find((c) => c.querySelector('.t')?.textContent === libelleCible)!;
    expect(tuile, `tuile « ${libelleCible} » introuvable pour ${entite}=${etatBrut}`).toBeDefined();
    expect(tuile.querySelector('.s')?.textContent).toBe(attendu);
  });

  // Jamais un mot anglais brut, quel que soit l'état — y compris le cas « état inconnu » : un
  // jeton fantaisiste NE DOIT PAS remonter tel quel à l'écran (règle du brief : « ne devine jamais
  // un état inconnu... ni un mot anglais, ni une chaîne vide »).
  it('aucun etat de lock./cover. ne fuit jamais un jeton anglais brut a l ecran', () => {
    const etat = new Etat();
    etat.appliquer(ev('lock.aqara_smart_lock_u200_lite', 'locked'));
    etat.appliquer(ev('cover.rideau_salon', 'closed'));
    const div = document.createElement('div');
    render(rendreCorps(etat, ECRANS.salon), div);
    const texte = div.textContent ?? '';
    for (const motAnglais of ['locked', 'unlocked', 'locking', 'unlocking', 'jammed',
                               'closed', 'opening', 'closing']) {
      expect(texte).not.toContain(motAnglais);
    }
  });
});

// Tâche 19 (2026-08-03) : les quatre tuiles ajoutées à la cuisine et au bureau (cf.
// `tests/pieces.test.ts` pour leur déclaration). Trois domaines n'avaient jamais atteint une
// rangée de commandes jusqu'ici — `fan.`, `binary_sensor.` et `vacuum.` — et retombaient donc tous
// les trois sur le repli générique d'`etiquette` (`rendu/corps.ts`), écrit pour les lumières : un
// ventilateur en marche s'y annonçait « Allumé », un Velux ouvert « Allumé », et un aspirateur à
// sa base « docked », c'est-à-dire un jeton anglais brut à l'écran — très exactement le défaut que
// la tâche 16 avait corrigé pour `lock.`/`cover.` et que ces trois domaines rouvraient.
describe('tâche 19 — étiquette, couleur et retour au doigt des nouvelles commandes', () => {
  /** État minimal où les quatre commandes d'une pièce sont utilisables — sans lui, `rendreCorps`
   *  écarte les tuiles muettes (`Etat.estUtilisable`) et un test « la tuile n'est pas colorée »
   *  passerait au vert parce qu'elle n'existe pas. */
  function etatCuisine(purificateur = 'on', aspirateur = 'docked'): Etat {
    const etat = new Etat();
    etat.appliquer(ev('todo.home_stock_shopping', '5'));
    etat.appliquer(ev('sensor.home_stock_next_meal', '2'));
    etat.appliquer(ev('vacuum.aspirateur_cuisine', aspirateur, { battery_level: 100 }));
    etat.appliquer(ev('fan.purificateur_air', purificateur, { percentage: 4 }));
    // Arrivées en commandes le 2026-08-29 : sans état posé, `Etat.estUtilisable` les écarte du
    // rendu et un test « cette tuile n'est pas inerte » passerait au vert faute de tuile.
    etat.appliquer(ev('light.hotte', 'off'));
    etat.appliquer(ev('cover.rideau_cuisine', 'closed', { current_position: 0 }));
    return etat;
  }

  function etatBureau(ventilateur = 'on', velux = 'on'): Etat {
    const etat = new Etat();
    etat.appliquer(ev('climate.radiateur', 'off', { temperature: 21 }));
    etat.appliquer(ev('light.lumiere_chambre', 'off'));
    etat.appliquer(ev('fan.chambre_ventilateur_tour', ventilateur, { percentage: 33 }));
    etat.appliquer(ev('binary_sensor.velux_ch_ouverture', velux, { device_class: 'door' }));
    return etat;
  }

  const tuile = (racine: HTMLElement, libelle: string) =>
    Array.from(racine.querySelectorAll('.commande'))
      .find((c) => c.querySelector('.t')?.textContent === libelle)!;

  it('un ventilateur dit « En marche » / « Arrêté », jamais « Allumé » (ce n\'est pas une lampe)', () => {
    render(rendreCorps(etatBureau('on'), ECRANS.bureau), hote);
    expect(tuile(hote, 'Ventilateur').querySelector('.s')?.textContent).toBe('En marche');
    render(rendreCorps(etatBureau('off'), ECRANS.bureau), hote);
    expect(tuile(hote, 'Ventilateur').querySelector('.s')?.textContent).toBe('Arrêté');
  });

  // 2026-08-29 — RÉGRESSION ASSUMÉE, écrite ici pour qu'elle ne se redécouvre pas à l'écran : le
  // purificateur a quitté les commandes pour la rangée du haut, qui ne rend NI étiquette d'état NI
  // fond actif. Il y perd son « En marche » / « Arrêté ». C'est le prix de la place rendue à la
  // Hotte et au Rideau, que le propriétaire a demandés (2026-08-29) — et la vue « Toute la
  // maison » ne pouvait pas l'accueillir, déjà pleine à 10/10 tuiles pour la cuisine.
  // La RÈGLE elle-même (`fan.` → « En marche »/« Arrêté », décidée par domaine et non par entité)
  // n'a pas changé et reste couverte par le Ventilateur du bureau, juste au-dessus.
  it('le purificateur est passé en rangée du haut : plus d\'étiquette d\'état, par construction', () => {
    render(rendreCorps(etatCuisine('on'), ECRANS.cuisine), hote);
    expect(tuile(hote, 'Purificateur')).toBeUndefined();
    const ambiance = Array.from(hote.querySelectorAll('.ambiance'))
      .find((a) => a.textContent?.includes('Purificateur'))!;
    expect(ambiance).toBeDefined();
    expect(ambiance.querySelector('.s')).toBeNull();
  });

  it('un ouvrant dit « Ouvert » / « Fermé », jamais « Allumé »', () => {
    render(rendreCorps(etatBureau('on', 'on'), ECRANS.bureau), hote);
    expect(tuile(hote, 'Velux').querySelector('.s')?.textContent).toBe('Ouvert');
    render(rendreCorps(etatBureau('on', 'off'), ECRANS.bureau), hote);
    expect(tuile(hote, 'Velux').querySelector('.s')?.textContent).toBe('Fermé');
  });

  // « Aspirer ici » est un LANCEUR d'action, pas un afficheur d'état — exactement comme la même
  // tuile dans « Toute la maison », qui n'a jamais montré que son libellé. Deux raisons de ne rien
  // écrire sous le libellé : aucun jeton anglais (`docked`, `cleaning`…) ne peut fuir à l'écran,
  // et pendant un nettoyage le bloc central du mode `menage` est SEUL à porter l'état de
  // l'aspirateur — sinon la même donnée s'écrirait deux fois sur la même tablette.
  // « Aspirer ici » a suivi le purificateur dans la rangée du haut le 2026-08-29 — et n'y perd
  // RIEN : lanceur d'action, elle n'a jamais affiché d'état, c'était même l'unique étiquette vide
  // de l'application. La garantie qui compte reste la même et se vérifie toujours : aucun jeton
  // anglais (`docked`, `cleaning`…) ne peut fuir sous son libellé, quel que soit l'état du robot.
  it('« Aspirer ici » n\'affiche aucun état, à sa base comme en plein nettoyage', () => {
    for (const etatVacuum of ['docked', 'cleaning', 'returning', 'error']) {
      render(rendreCorps(etatCuisine('on', etatVacuum), ECRANS.cuisine), hote);
      const tuileAspi = Array.from(hote.querySelectorAll('.ambiance'))
        .find((a) => a.textContent?.includes('Aspirer ici'))!;
      expect(tuileAspi, `état ${etatVacuum}`).toBeDefined();
      expect(tuileAspi.textContent?.trim(), `état ${etatVacuum}`).toBe('Aspirer ici');
    }
  });

  // Le repli générique d'`etiquette` rend l'état BRUT (`return e.etat`) pour tout ce qu'aucune
  // branche ne reconnaît : c'est par là que « docked » est arrivé à l'écran. Contrôle exhaustif
  // sur les états réellement possibles de ces trois domaines, sur les deux pièces concernées —
  // aucun ne doit ressortir tel quel sous un libellé de tuile.
  it('aucun jeton d\'état brut de fan./binary_sensor./vacuum. ne ressort tel quel', () => {
    const bruts = ['docked', 'cleaning', 'returning', 'idle', 'paused', 'error', 'on', 'off'];
    const sousTitres = (r: HTMLElement) =>
      Array.from(r.querySelectorAll('.commande .s')).map((e) => e.textContent ?? '');
    for (const etatVacuum of ['docked', 'cleaning', 'returning', 'paused', 'idle', 'error']) {
      render(rendreCorps(etatCuisine('on', etatVacuum), ECRANS.cuisine), hote);
      for (const s of sousTitres(hote)) expect(bruts, `« ${s} »`).not.toContain(s);
    }
    for (const marche of ['on', 'off']) {
      for (const ouvert of ['on', 'off']) {
        render(rendreCorps(etatBureau(marche, ouvert), ECRANS.bureau), hote);
        for (const s of sousTitres(hote)) expect(bruts, `« ${s} »`).not.toContain(s);
      }
    }
  });

  // Règle des tablettes murales : « actif » = en marche / ouvert. Sans branche de domaine, un
  // purificateur en marche et un Velux ouvert restaient gris en permanence — la couleur, qui est
  // la seule information lisible de loin, mentait.
  it('un ventilateur en marche et un ouvrant ouvert sont colorés ; à l\'arrêt/fermés, non', () => {
    render(rendreCorps(etatBureau('on', 'on'), ECRANS.bureau), hote);
    expect(tuile(hote, 'Ventilateur').classList.contains('actif')).toBe(true);
    expect(tuile(hote, 'Velux').classList.contains('actif')).toBe(true);
    render(rendreCorps(etatBureau('off', 'off'), ECRANS.bureau), hote);
    expect(tuile(hote, 'Ventilateur').classList.contains('actif')).toBe(false);
    expect(tuile(hote, 'Velux').classList.contains('actif')).toBe(false);
  });

  // Contre-épreuve : un lanceur d'action n'a pas d'état actif/inactif à porter (règle des
  // tablettes murales, CLAUDE.md du dépôt HA : scènes et lanceurs d'aspirateur restent en couleur
  // inactive). La tuile reste grise même pendant que l'aspirateur nettoie.
  it('« Aspirer ici » n\'est jamais colorée, même pendant le nettoyage', () => {
    render(rendreCorps(etatCuisine('on', 'cleaning'), ECRANS.cuisine), hote);
    const tuileAspi = Array.from(hote.querySelectorAll('.ambiance'))
      .find((a) => a.textContent?.includes('Aspirer ici'))!;
    // La rangée du haut ne porte aucun fond « actif » : la garantie est désormais structurelle
    // plutôt que conditionnelle — c'est un renforcement, pas un affaiblissement.
    expect(tuileAspi.classList.contains('actif')).toBe(false);
  });

  // Règle du propriétaire : une tuile qui ne déclenche RIEN ne donne aucun retour au doigt ; une
  // tuile qui agit, si. `interaction.ts` ne fait rien d'un appui sans `service` (aucun optimisme,
  // aucun appel), et `geste.ts` n'entre même pas dans sa machine à états sans jauge : le Velux est
  // donc la première tuile réellement inerte de l'application. « Chauffage » est la contre-épreuve
  // qui compte : sans `service` lui non plus, mais réglable au GLISSEMENT (jauge `climate.`), donc
  // il agit et doit garder son accusé de réception.
  it('la tuile inerte (Velux) porte la classe inerte ; celles qui agissent, jamais', () => {
    render(rendreCorps(etatBureau(), ECRANS.bureau), hote);
    expect(tuile(hote, 'Velux').classList.contains('inerte')).toBe(true);
    expect(tuile(hote, 'Chauffage').classList.contains('inerte')).toBe(false);
    expect(tuile(hote, 'Ventilateur').classList.contains('inerte')).toBe(false);
    // Tâche 6 : la tuile « Recette » n'est rendue que si `recetteOuvrable` vaut `true` (7e
    // paramètre) — sans lui, elle est absente du DOM, pas seulement masquée, donc `tuile()`
    // échouerait à la trouver et ce test perdrait son sens sur cette commande précise.
    render(rendreCorps(etatCuisine(), ECRANS.cuisine, undefined, undefined, undefined, false, true), hote);
    // « Recette » n'a pas de service mais ouvre une vue interne (`vue`) : elle agit, elle accuse.
    expect(tuile(hote, 'Recette').classList.contains('inerte')).toBe(false);
    // La Hotte et le Rideau, arrivés en commandes le 2026-08-29, agissent tous les deux : la
    // première par `light.toggle`, le second par son script (et il porte en plus une jauge).
    expect(tuile(hote, 'Hotte').classList.contains('inerte')).toBe(false);
    expect(tuile(hote, 'Rideau').classList.contains('inerte')).toBe(false);
  });

  it('base.css désarme réellement le retour au doigt d\'une commande inerte', () => {
    const css = readFileSync(join(process.cwd(), 'src/styles/base.css'), 'utf8');
    // `content: none` supprime la génération même de la boîte `::after` (jamais seulement son
    // opacité), même patron que `.ambiance.inactif` et `.vt-bouton.vt-attente`.
    expect(css).toMatch(/\.commande\.inerte::after\s*\{\s*content:\s*none;\s*\}/);
    // Et le rayon d'angle ne se resserre plus au contact : il est réaffirmé à sa valeur de repos.
    expect(css).toMatch(/\.commande\.inerte:active\s*\{[^}]*border-radius:\s*var\(--sh-xl\)/);
  });
});
