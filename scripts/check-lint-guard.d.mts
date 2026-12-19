export interface LintGuardViolation {
  file: string;
  line: number;
  message: string;
}

export function checkLintGuard(rootDir: string): LintGuardViolation[];
