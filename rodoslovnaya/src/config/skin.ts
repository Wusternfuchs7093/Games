/** Clay colours a player can pick. */
export const CLAY: readonly number[] = [
  0xd9813f, 0xc9543c, 0xe3b04b, 0x8fa24a, 0x3f8f7a, 0x2f7f9e,
  0x44598f, 0x7a5390, 0xb8557f, 0xe9d3ae, 0x8a5f46, 0x4a4650,
];
export const GLOWS: readonly number[] = [
  0x7cf5e0, 0x9dff8a, 0xffe27a, 0xff9a5c, 0xff7ab0, 0xb79bff,
];
export const PATTERNS = ['plain', 'belly', 'stripes', 'spots', 'rings'] as const;
export type PatternId = (typeof PATTERNS)[number];
