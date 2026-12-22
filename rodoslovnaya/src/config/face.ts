/** Cartoon acting: eyelids, pupils, springs. Lid edges are angles above the line of sight, degrees. */
export type Mood = 'calm' | 'happy' | 'focus' | 'angry' | 'scared' | 'hurt' | 'strain';

export interface MoodPose {
  upper: number;
  lower: number;
  /** Tilt of the lids towards the nose, radians. */
  frown: number;
  pupil: number;
}

export const MOODS: Record<Mood, MoodPose> = {
  calm: { upper: 46, lower: -50, frown: 0.05, pupil: 1 },
  happy: { upper: 38, lower: -20, frown: -0.12, pupil: 1.06 },
  focus: { upper: 34, lower: -36, frown: 0.12, pupil: 1.25 },
  angry: { upper: 22, lower: -30, frown: 0.5, pupil: 0.7 },
  scared: { upper: 78, lower: -72, frown: -0.3, pupil: 0.55 },
  hurt: { upper: 4, lower: -4, frown: 0.3, pupil: 0.8 },
  strain: { upper: 16, lower: -14, frown: 0.25, pupil: 0.75 },
};

export const ACTING = {
  /** Lid position in the built mesh, degrees. */
  restEdge: 50,
  lidSpring: [190, 17],
  stretchSpring: [170, 13],
  mouthSpring: [320, 20],
  blinkEvery: [1.6, 4.8],
  blinkTime: 0.15,
  glanceEvery: [0.7, 2.6],
  /** Largest turn of an eyeball, radians. */
  eyeTurn: 0.6,
  gulpTime: 0.55,
  gulpSize: 0.3,
} as const;
