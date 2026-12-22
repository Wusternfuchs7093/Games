import type { PartKind } from '../config/parts';
import type { Genome } from '../genome/types';

export type StageId = 'cell' | 'ocean' | 'creature' | 'tribe' | 'civilization';
export const STAGES: readonly StageId[] = ['cell', 'ocean', 'creature', 'tribe', 'civilization'];
/** Stages that can be played now. */
export type PlayableStage = 'cell' | 'ocean';

/** Way of life picked at the start: hunter, plant eater or both. */
export type Diet = 'meat' | 'plant' | 'both';

/** Everything that passes from one stage to the next. */
export interface Lineage {
  name: string;
  diet: Diet;
  genome: Genome;
  generation: number;
  dna: number;
  /** Body parts the kin has found. Others are hidden in the editor. */
  unlocked: PartKind[];
  /** What the kin has eaten and beaten, for its history. */
  deeds: { plants: number; meat: number; wins: number };
}

export interface StageResult {
  lineage: Lineage;
}

/** Common shape of every stage. Implementations do not know about Three.js or the page. */
export interface StageModule<Saved> {
  init(lineage: Lineage, saved?: Saved): void;
  update(dt: number): void;
  serialize(): Saved;
  finish(): StageResult;
  dispose(): void;
}
