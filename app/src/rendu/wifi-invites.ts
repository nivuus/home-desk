/** The `#wifi-invites` sub-view: the QR code that joins the guest network, its name and its
 *  password, read from the guest Wi-Fi tile's entity (`WIFI_INVITES.entite`, `rendu/maison.ts`,
 *  published by the Nivuus agent from hostapd's own files). The password is rendered HERE and
 *  nowhere else on the wall.
 *
 *  A pure render: with the sensor absent, unavailable or unparseable it draws an empty state with
 *  no QR and no password. Going home in that case is `paintSubView`'s decision (`boot/subviews.ts`),
 *  which reads the same `guestJoin` as this render, so the two cannot disagree. */
import { html, nothing, type TemplateResult } from 'lit';
import type { Etat } from '../etat';
import { guestJoin, qrPath, wifiQrPayload, type GuestJoin } from '../wifi-qr';
import { WIFI_INVITES } from './maison';
import { icone } from './icones';
import { t } from '../i18n';

/** Leaves the view if it is open, and says whether it was. The one way the app closes it on its
 *  own (night screen, screen off, the wall collapsing before the screen goes off): the password
 *  never outlives what is on the wall. */
export function closeGuestWifi(): boolean {
  if (location.hash !== WIFI_INVITES.vue) return false;
  location.hash = '';
  return true;
}

/** The matrix as one SVG path. The white rectangle covers the whole viewBox, quiet zone
 *  included (`size` already counts it): a scanner needs dark modules on light, whatever the
 *  palette of the wall. */
function qr(j: GuestJoin): TemplateResult {
  const { size, d } = qrPath(wifiQrPayload(j));
  return html`<svg class="wifi-qr" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"
    role="presentation"><rect width=${size} height=${size} fill="#fff"/><path d=${d} fill="#000"/></svg>`;
}

function details(j: GuestJoin): TemplateResult {
  const m = t().guestWifi;
  return html`
    <div class="wifi-texte">
      <div class="wifi-consigne">${m.scan}</div>
      <div class="wifi-ligne"><span class="wifi-libelle">${m.network}</span>
        <span class="wifi-valeur">${j.ssid}</span></div>
      ${j.security === 'nopass' ? nothing : html`
      <div class="wifi-ligne wifi-password"><span class="wifi-libelle">${m.password}</span>
        <span class="wifi-valeur">${j.password}</span></div>`}
    </div>`;
}

/** The whole view closes on a press anywhere: there is nothing to act on, only to read. */
export function rendreWifiInvites(etat: Etat, entite: string): TemplateResult {
  const j = guestJoin(etat, entite);
  return html`
    <div class="corps wifi-invites" data-mvt="vue:wifi-invites"
         @pointerdown=${() => { location.hash = ''; }}>
      ${j === null
        ? html`<div class="wifi-absent">${icone('wifi')}${t().guestWifi.absent}</div>`
        : html`${qr(j)}${details(j)}`}
    </div>`;
}
