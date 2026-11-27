import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import skill from "../../../skills/chipmunk/SKILL.md" with { type: "text" };

export const SKILL_MD: string = skill;

/** Skill folders of the agents we know; `agents` is the shared Agent Skills location (pi and others). */
export const AGENT_DIRS: Record<string, string> = {
  claude: join(homedir(), ".claude", "skills"),
  codex: join(homedir(), ".codex", "skills"),
  agents: join(homedir(), ".agents", "skills"),
};

/** Writes skills/chipmunk/SKILL.md into each target; returns the files written. */
export function installSkill(targets: string[]): string[] {
  const written: string[] = [];
  for (const dir of targets) {
    const folder = join(dir, "chipmunk");
    mkdirSync(folder, { recursive: true });
    const file = join(folder, "SKILL.md");
    writeFileSync(file, SKILL_MD);
    written.push(file);
  }
  return written;
}

/** For `--agent all`: the agents whose config folder exists on this machine. */
export function detectedAgents(): string[] {
  return Object.entries(AGENT_DIRS).filter(([, d]) => existsSync(join(d, ".."))).map(([k]) => k);
}
