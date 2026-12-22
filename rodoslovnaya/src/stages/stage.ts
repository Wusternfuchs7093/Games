import type { Genome } from '../genome/types';

/** Everything that passes from one stage to the next. */
export interface Lineage {
  genome: Genome;
  generation: number;
  dna: number;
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
