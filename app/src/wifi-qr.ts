import { encode } from 'uqr';
import type { Etat } from './etat';

/** Join details of the guest Wi-Fi, as published by the mqtt agent on the guest Wi-Fi tile's
 *  entity (`WIFI_INVITES.entite`, `rendu/maison.ts`). */
export interface GuestJoin {
  ssid: string;
  password: string;
  security: 'WPA' | 'nopass';
  hidden: boolean;
}

/** Reads the sensor attributes; null when the SSID is missing, the security type is unknown, or
 *  a WPA network carries no password (its QR could not join anything). */
export function joinFromAttributes(attrs: Record<string, unknown> | undefined): GuestJoin | null {
  if (!attrs) return null;
  const { ssid, password, security, hidden } = attrs;
  if (typeof ssid !== 'string' || ssid === '') return null;
  if (security !== 'WPA' && security !== 'nopass') return null;
  if (security === 'WPA' && (typeof password !== 'string' || password === '')) return null;
  return {
    ssid,
    password: security === 'WPA' ? password as string : '',
    security,
    hidden: hidden === true,
  };
}

/** The join data when the sensor is usable and its attributes parse, `null` otherwise. The one
 *  guard shared by the whole-house tile (inert when `null`) and the view (never painted when
 *  `null`), so that a live tile always opens a view. */
export function guestJoin(etat: Etat, entite: string): GuestJoin | null {
  if (!etat.estUtilisable(entite)) return null;
  return joinFromAttributes(etat.lire(entite)?.attributs);
}

/** Escapes the characters that are special in the WIFI: QR syntax. */
function escapeField(value: string): string {
  return value.replace(/[\\;,:"]/g, (c) => `\\${c}`);
}

/** Standard "WIFI:" join payload understood by the iOS and Android cameras. */
export function wifiQrPayload(j: GuestJoin): string {
  let out = `WIFI:T:${j.security};S:${escapeField(j.ssid)};`;
  if (j.security !== 'nopass') out += `P:${escapeField(j.password)};`;
  if (j.hidden) out += 'H:true;';
  return `${out};`;
}

/**
 * Encodes the payload (UTF-8 bytes, ECC M, 4-module quiet zone) as one SVG path,
 * one unit per module: render with viewBox="0 0 size size".
 */
export function qrPath(payload: string): { size: number; d: string } {
  const { data, size } = encode(payload, { ecc: 'M', border: 4 });
  let d = '';
  for (let y = 0; y < size; y++) {
    let x = 0;
    while (x < size) {
      if (!data[y][x]) { x++; continue; }
      const start = x;
      while (x < size && data[y][x]) x++;
      const w = x - start;
      d += `M${start} ${y}h${w}v1h-${w}z`;
    }
  }
  return { size, d };
}
