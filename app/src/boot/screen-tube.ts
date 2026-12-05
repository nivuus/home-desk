/** The whole wall as a cathode-ray tube: it collapses to a line just before its screen is turned
 *  off (`home_desk.fermer_ecran`, relayed by the `home_desk/fermetures` subscription) and springs
 *  from that line when the screen comes back on (`visibilitychange` to visible, measured 30 ms
 *  after the backlight). The transition itself is `tube.ts`; this module only decides WHEN.
 *
 *  The rule that matters most: the wall is never left as a line on a lit screen.
 *  - Hidden (the screen went off, whoever turned it off): parked as the line, without animation,
 *    so that every wake starts from black and opens.
 *  - Visible again: opens.
 *  - A close received while hidden is ignored: a frozen page may only process it at wake.
 *  - Closed but still visible a few seconds later (the screen was not turned off after all):
 *    opens by itself. The first touch on a parked wall opens it too, and actuates nothing.
 *  - Reduced motion: none of this, and never parked.
 *
 *  The clip is on `#app`, so everything the page shows collapses with it, an animation overlay
 *  included; around the line the page is black (`html.tube-ecran`, `styles/animation.css`). */
import { ouvrirTube, fermerTube, LIGNE } from '../tube';
import type { AbonnableEvenements } from '../rechargement';
import type { ScreenState } from './state';
import { closeGuestWifi } from '../rendu/wifi-invites';

/** The integration's subscription (`const.WS_FERMETURES`), written on both sides. */
const COMMANDE = 'home_desk/fermetures';
/** How long a collapsed wall may stay visible before it reopens by itself. */
export const REOUVERTURE_MS = 5_000;

type Etat = 'ouvert' | 'fermeture' | 'ferme' | 'ouverture';

export function armerTubeEcran(cx: AbonnableEvenements, nomEcran: string, s: ScreenState): void {
  if (s.niveauInitial === 'aucun') return;
  const racine = s.racine;
  let etat: Etat = 'ouvert';
  let enCours: Animation | null = null;
  let minuteur: ReturnType<typeof setTimeout> | undefined;

  const arreter = (): void => {
    enCours?.cancel();
    enCours = null;
    clearTimeout(minuteur);
    minuteur = undefined;
  };
  const garer = (): void => {
    arreter();
    document.documentElement.classList.add('tube-ecran');
    racine.style.clipPath = LIGNE;
    etat = 'ferme';
  };
  const ouvrir = (): void => {
    if (etat === 'ouvert' || etat === 'ouverture') return;
    arreter();
    etat = 'ouverture';
    const anim = ouvrirTube(racine);
    enCours = anim;
    anim.finished.then(() => {
      if (enCours !== anim) return;   // parked or closed again meanwhile
      racine.style.clipPath = '';
      document.documentElement.classList.remove('tube-ecran');
      anim.cancel();
      enCours = null;
      etat = 'ouvert';
    }, () => {});
  };
  const fermer = (): void => {
    if (document.hidden || etat === 'ferme' || etat === 'fermeture') return;
    arreter();
    etat = 'fermeture';
    document.documentElement.classList.add('tube-ecran');
    const anim = fermerTube(racine);
    enCours = anim;
    anim.finished.then(() => {
      if (enCours !== anim) return;
      racine.style.clipPath = LIGNE;
      anim.cancel();
      enCours = null;
      etat = 'ferme';
    }, () => {});
    minuteur = s.d.minuteurFn(() => { if (!document.hidden) ouvrir(); }, REOUVERTURE_MS);
  };

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) garer();
    else ouvrir();
  });
  // On `document`, in capture: a parked `#app` is clipped to the line and no longer receives the
  // touches around it. The touch that reopens the wall reaches no control.
  document.addEventListener('pointerdown', (ev) => {
    if (etat !== 'ferme' && etat !== 'fermeture') return;
    ev.stopPropagation();
    ev.preventDefault();
    ouvrir();
  }, true);
  // The close precedes the screen going off: the guest Wi-Fi view is left here, whatever the
  // tube does with the close, so that the wall never reopens on its password. With reduced motion
  // there is no subscription at all; the `visibilitychange` of `wireScreen` closes it then.
  cx.abonner({ type: COMMANDE, nom: nomEcran }, () => {
    closeGuestWifi();
    fermer();
  });
}
