import type { Diet } from '../stages/stage';

/** Round badge with a rim and a soft light from above. */
const badge = (id: string, light: string, mid: string, dark: string, defs: string, body: string) => `<svg viewBox="0 0 120 120" aria-hidden="true">
  <defs>
    <radialGradient id="${id}-g" cx=".38" cy=".26" r=".9"><stop offset="0" stop-color="${light}"/><stop offset=".55" stop-color="${mid}"/><stop offset="1" stop-color="${dark}"/></radialGradient>
    <linearGradient id="${id}-r" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3d6"/><stop offset="1" stop-color="#c79a63"/></linearGradient>
    <clipPath id="${id}-c"><circle cx="60" cy="60" r="50"/></clipPath>${defs}
  </defs>
  <circle cx="60" cy="63" r="56" fill="#35241f" opacity=".28"/><circle cx="60" cy="60" r="56" fill="url(#${id}-r)"/><circle cx="60" cy="60" r="50.500" fill="${dark}"/><circle cx="60" cy="60" r="49" fill="url(#${id}-g)"/>
  <g clip-path="url(#${id}-c)">${body}</g>
  <path d="M20 44C27 25 43 15 62 15" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity=".5"/>
</svg>`;

const blade = (x: number, top: number, lean: number, w: number, fill: string) => `<path d="M${x - w} 122Q${x - w * 0.6 + lean * 0.3} ${(122 + top) / 2} ${x + lean} ${top}Q${x + w * 0.8 + lean * 0.35} ${(126 + top) / 2} ${x + w} 122Z" fill="${fill}"/>`;

/** A young sprout above the grass. */
const PLANT = badge('ep', '#c9f27a', '#5fb23a', '#25692c', `
    <linearGradient id="ep-l" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f3ffc0"/><stop offset="1" stop-color="#8edb45"/></linearGradient>`, `
  ${blade(20, 74, -8, 6, '#2f7d33')}${blade(98, 70, 9, 6, '#2f7d33')}${blade(34, 82, -3, 6, '#3d9438')}${blade(84, 80, 6, 6, '#3d9438')}
  <path d="M60 116C60 92 57 78 60 58" fill="none" stroke="#1f5c2a" stroke-width="10" stroke-linecap="round"/>
  <path d="M60 116C60 92 57 78 60 58" fill="none" stroke="#dff7a0" stroke-width="5" stroke-linecap="round"/>
  <path d="M59 66C35 70 21 56 19 34C43 31 60 43 59 66Z" fill="url(#ep-l)" stroke="#1f5c2a" stroke-width="4" stroke-linejoin="round"/>
  <path d="M61 60C61 36 76 23 101 24C103 47 87 62 61 60Z" fill="url(#ep-l)" stroke="#1f5c2a" stroke-width="4" stroke-linejoin="round"/>
  <path d="M55 62C47 51 39 45 29 41M65 56C74 45 82 38 92 32M45 53l-1-9M38 47l-9 1M75 45l1-9M83 38l9 2" fill="none" stroke="#3f8f36" stroke-width="3" stroke-linecap="round"/>
  ${blade(12, 92, -5, 7, '#58b042')}${blade(47, 95, -4, 6, '#58b042')}${blade(74, 93, 5, 6, '#58b042')}${blade(108, 90, 6, 7, '#58b042')}
  <circle cx="82" cy="50" r="4.500" fill="#fff" opacity=".85"/>`);

/** Open jaws under angry eyes. */
const MEAT = badge('em', '#ff9a74', '#d63a2c', '#7a1420', `
    <linearGradient id="em-t" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fffdf2"/><stop offset="1" stop-color="#f0d6a8"/></linearGradient>`, `
  <path d="M15 27 48 42C46 54 24 55 15 27Z" fill="#ffd84a" stroke="#5c0f18" stroke-width="4" stroke-linejoin="round"/><path d="M105 27 72 42C74 54 96 55 105 27Z" fill="#ffd84a" stroke="#5c0f18" stroke-width="4" stroke-linejoin="round"/>
  <ellipse cx="35.500" cy="42" rx="3" ry="6" fill="#35101a"/><ellipse cx="84.500" cy="42" rx="3" ry="6" fill="#35101a"/>
  <path d="M14 62C35 54 85 54 106 62C106 92 86 108 60 108C34 108 14 92 14 62Z" fill="#3a0a14" stroke="#5c0f18" stroke-width="4" stroke-linejoin="round"/>
  <path d="M36 98C42 84 52 82 60 88C68 82 78 84 84 98C70 108 50 108 36 98Z" fill="#f0697a"/>
  <g fill="url(#em-t)" stroke="#5c0f18" stroke-width="2.500" stroke-linejoin="round">
    <path d="M18 60 23 76 31 57.500Z"/><path d="M31 57.500 40 88 50 56.300Z"/><path d="M50 56.300 60 71 70 56.300Z"/><path d="M70 56.300 80 88 89 57.500Z"/><path d="M89 57.500 97 76 102 60Z"/>
    <path d="M25 91 34 76 42 103Z"/><path d="M78 103 86 76 95 91Z"/><path d="M50 106.500 55 95 60 107.500Z"/><path d="M60 107.500 65 95 70 106.500Z"/>
  </g>`);

/** Half a leaf and half a fang around a drop of water. */
const BOTH = badge('eb', '#9be4ff', '#2f86d6', '#143a7c', `
    <linearGradient id="eb-l" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e6ffae"/><stop offset="1" stop-color="#66bf3c"/></linearGradient>
    <linearGradient id="eb-t" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fffdf2"/><stop offset="1" stop-color="#ecc88f"/></linearGradient>
    <radialGradient id="eb-d" cx=".4" cy=".6" r=".7"><stop offset="0" stop-color="#e8fbff"/><stop offset="1" stop-color="#58c0f2"/></radialGradient>`, `
  <path d="M0 84Q15 76 30 84T60 84T90 84T120 84V120H0Z" fill="#1d58a8" opacity=".75"/><path d="M0 96Q15 88 30 96T60 96T90 96T120 96V120H0Z" fill="#123f86"/>
  <path d="M55 24C24 26 11 56 30 92C52 82 62 52 55 24Z" fill="url(#eb-l)" stroke="#12356e" stroke-width="4" stroke-linejoin="round"/>
  <path d="M51 33C46 54 40 70 31 86M46 51l-15-3M42 63l-15 0M48 44l5 6M43 58l8 6" fill="none" stroke="#3b8a33" stroke-width="3" stroke-linecap="round"/>
  <path d="M63 34C74 22 94 21 105 32C108 60 100 84 82 103C87 80 82 62 66 48C61 43 60 38 63 34Z" fill="url(#eb-t)" stroke="#12356e" stroke-width="4" stroke-linejoin="round"/>
  <path d="M97 38C98 54 96 66 91 77" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".9"/>
  <path d="M62 60C70 73 76 80 76 88A14.500 14.500 0 0 1 47 88C47 80 54 73 62 60Z" fill="url(#eb-d)" stroke="#12356e" stroke-width="4" stroke-linejoin="round"/>
  <path d="M54 88a8 8 0 0 0 6 7" fill="none" stroke="#fff" stroke-width="3.500" stroke-linecap="round"/>`);

export const EMBLEMS: Record<Diet, string> = { plant: PLANT, meat: MEAT, both: BOTH };
