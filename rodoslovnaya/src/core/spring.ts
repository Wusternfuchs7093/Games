/** Damped spring: goes past the target a little and settles, which reads as cartoon motion. */
export class Spring {
  velocity = 0;
  target: number;

  constructor(public value: number, private readonly stiffness: number, private readonly damping: number) {
    this.target = value;
  }

  kick(speed: number): void {
    this.velocity += speed;
  }

  update(dt: number): number {
    // Small steps keep a stiff spring stable at a low frame rate.
    for (let left = dt; left > 0; left -= 1 / 120) {
      const h = Math.min(left, 1 / 120);
      this.velocity += ((this.target - this.value) * this.stiffness - this.velocity * this.damping) * h;
      this.value += this.velocity * h;
    }
    return this.value;
  }
}
