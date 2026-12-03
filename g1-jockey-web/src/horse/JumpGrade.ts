/** 飛越 grade of a horse, S (best) to D, from its jumping ability (a horse never schooled over fences is a D). */
export type JumpGrade = 'S' | 'A' | 'B' | 'C' | 'D';

export const DEFAULT_JUMPING = 40;

export function jumpGrade(jumping: number | undefined): JumpGrade {
  const v = jumping ?? DEFAULT_JUMPING;
  return v >= 85 ? 'S' : v >= 72 ? 'A' : v >= 58 ? 'B' : v >= 45 ? 'C' : 'D';
}
