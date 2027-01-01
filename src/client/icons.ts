import type { Weapon } from '../shared/physics'

// Kill feed icons. The gun silhouettes follow the first-person weapons' shapes
// (the box AK's parts, the sniper's tube and scope; the sword from the flat of
// its blade), so each symbol reads as the weapon in hand.
const RIFLE = `<svg class="feed-gun" viewBox="0 0 56 18" aria-hidden="true"><path d="M29.5 7.8 L17.4 7.8 L17.4 4.0 L29.5 4.0Z"/><path d="M29.5 4.4 L22.2 4.4 L22.2 3.3 L29.5 3.3Z"/><path d="M37.6 7.5 L29.7 7.5 L29.7 4.7 L37.6 4.7Z"/><path d="M40.5 5.0 L30.0 5.0 L30.0 3.9 L40.5 3.9Z"/><path d="M47.0 5.7 L37.4 5.7 L37.4 4.4 L47.0 4.4Z"/><path d="M44.6 4.7 L43.6 4.7 L43.6 1.5 L44.6 1.5Z"/><path d="M44.8 1.6 L44.0 1.6 L44.0 1.0 L44.8 1.0Z"/><path d="M23.0 7.2 L21.8 12.8 L19.5 12.3 L20.7 6.7Z"/><path d="M17.9 9.0 L10.0 9.0 L10.0 4.6 L17.9 4.6Z"/><path d="M10.0 9.2 L9.0 9.2 L9.0 4.4 L10.0 4.4Z"/><path d="M22.8 3.5 L21.6 3.5 L21.6 2.6 L22.8 2.6Z"/><path d="M22.6 2.7 L22.1 2.7 L22.1 2.4 L22.6 2.4Z"/><path d="M29.4 7.3 L27.9 14.7 L24.8 14.1 L26.3 6.6Z"/><path d="M27.9 14.4 L26.8 17.0 L24.1 15.9 L25.3 13.3Z"/></svg>`

const SNIPER = `<svg class="feed-gun" viewBox="0 0 56 18" aria-hidden="true"><path d="M17.0 12.1 L12.4 14.1 L10.6 10.1 L15.2 8.0Z"/><path d="M11.8 12.0 L1.7 12.3 L1.6 7.9 L11.6 7.6Z"/><path d="M11.1 8.5 L5.2 8.7 L5.2 7.2 L11.1 7.1Z"/><path d="M1.7 12.2 L1.0 12.2 L1.0 7.4 L1.7 7.4Z"/><path d="M34.5 11.3 L20.9 11.3 L20.9 9.1 L34.5 9.1Z"/><path d="M33.6 9.3 L21.8 9.3 L21.8 8.6 L33.6 8.6Z"/><path d="M24.2 9.9 L13.5 9.9 L13.5 7.1 L24.2 7.1Z"/><path d="M18.4 10.3 L13.9 10.3 L13.9 9.4 L18.4 9.4Z"/><path d="M16.3 11.2 L15.8 11.4 L15.4 10.2 L15.9 10.1Z"/><path d="M22.8 8.5 L14.8 8.5 L14.8 7.9 L22.8 7.9Z"/><path d="M52.3 8.7 L28.6 8.5 L28.6 7.7 L52.3 7.5Z"/><path d="M55.0 8.7 L52.0 8.8 L52.0 7.4 L55.0 7.4Z"/><path d="M52.5 8.8 L52.2 8.8 L52.2 7.4 L52.5 7.4Z"/><path d="M54.3 8.8 L53.9 8.8 L53.9 7.4 L54.3 7.4Z"/><path d="M40.5 11.8 L29.2 11.8 L29.2 11.4 L40.5 11.4Z"/><path d="M29.6 11.8 L28.2 11.8 L28.2 11.1 L29.6 11.1Z"/><path d="M28.3 6.0 L16.4 6.0 L16.4 4.8 L28.3 4.8Z"/><path d="M31.3 6.4 L27.7 6.1 L27.7 4.7 L31.3 4.4Z"/><path d="M17.5 6.2 L14.2 6.3 L14.2 4.5 L17.5 4.7Z"/><path d="M20.7 6.2 L19.9 6.2 L19.9 4.6 L20.7 4.6Z"/><path d="M25.5 6.2 L24.6 6.2 L24.6 4.6 L25.5 4.6Z"/><path d="M20.8 7.6 L19.8 7.6 L19.8 6.0 L20.8 6.0Z"/><path d="M25.5 7.6 L24.6 7.6 L24.6 6.0 L25.5 6.0Z"/><path d="M22.8 5.0 L22.0 5.0 L22.0 3.9 L22.8 3.9Z"/><path d="M20.8 13.8 L18.3 14.0 L18.0 10.6 L20.5 10.4Z"/><path d="M20.6 13.8 L18.0 14.0 L18.0 13.7 L20.6 13.4Z"/></svg>`

const SWORD = `<svg class="feed-gun" viewBox="0 0 56 18" aria-hidden="true"><path d="M55.0 9.3 L52.9 9.9 L49.0 10.5 L42.8 11.0 L34.3 11.4 L25.0 11.7 L18.0 11.9 L15.3 11.9 L15.3 6.1 L18.0 6.1 L25.0 6.3 L34.3 6.6 L42.8 7.0 L49.0 7.5 L52.9 8.1 L55.0 8.7Z"/><path d="M15.6 9.9 L13.6 9.9 L13.6 8.1 L15.6 8.1Z"/><path d="M16.5 1.9 L14.9 8.3 L13.9 8.0 L15.4 1.6Z"/><path d="M16.5 16.1 L15.4 16.4 L13.9 10.0 L14.9 9.7Z"/><circle cx="16.0" cy="1.8" r="0.7"/><circle cx="16.0" cy="16.2" r="0.7"/><path d="M16.9 9.7 L14.2 9.7 L14.2 8.3 L16.9 8.3Z"/><path d="M14.6 9.9 L3.6 9.9 L3.6 8.1 L14.6 8.1Z"/><path d="M14.5 10.0 L3.3 10.0 L3.3 8.0 L14.5 8.0Z"/><path d="M14.6 10.0 L13.7 10.0 L13.7 8.0 L14.6 8.0Z"/><circle cx="2.7" cy="9.0" r="1.3"/><circle cx="1.7" cy="9.0" r="0.5"/></svg>`

export const weaponIcon: Record<Weapon, string> = { rifle: RIFLE, sniper: SNIPER, sword: SWORD }

// Kill-type badges, laid over the weapon like CS2's headshot and penetration marks.
const TAG_HEADSHOT = `<svg class="feed-tag" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="4.2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8 1.2v2.5M8 12.3v2.5M1.2 8h2.5M12.3 8h2.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="8" cy="8" r="1.2" fill="currentColor"/></svg>`

const TAG_GUARD = `<svg class="feed-tag" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.3 13.5 3v4.2c0 3.3-2.2 5.5-5.5 7-3.3-1.5-5.5-3.7-5.5-7V3z" fill="currentColor"/><path d="M8.7 2.6 6.6 7l2.5 1.5-1.7 4.6" fill="none" stroke="#1b332f" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/></svg>`

export type KillMarks = { head?: boolean; parry?: boolean }

/** Weapon cell for the kill feed: the weapon silhouette with kill-type badges on top. */
export function feedWeapon(weapon: Weapon, label: string, marks: KillMarks): string {
  const tags =
    (marks.head ? `<span title="Headshot">${TAG_HEADSHOT}</span>` : '') +
    (marks.parry ? `<span title="Through sword guard">${TAG_GUARD}</span>` : '')
  const name =
    label + (marks.head ? ', headshot' : '') + (marks.parry ? ', through sword guard' : '')
  return `<span class="feed-weapon" role="img" aria-label="${name}">${weaponIcon[weapon]}${
    tags ? `<span class="feed-tags">${tags}</span>` : ''
  }</span>`
}
