/** Opens `url` in the default browser; false if there is no way to. */
export async function openBrowser(url: string): Promise<boolean> {
  const cmd =
    process.platform === "darwin" ? ["open", url]
    : process.platform === "win32" ? ["cmd", "/c", "start", "", url]
    : ["xdg-open", url];
  try {
    const p = Bun.spawn(cmd, { stdout: "ignore", stderr: "ignore" });
    return (await p.exited) === 0;
  } catch {
    return false;
  }
}

/** No screen to open a browser on: SSH sessions, Linux without a display. */
export function looksHeadless(env = process.env): boolean {
  if (env.SSH_CONNECTION || env.SSH_TTY) return true;
  return process.platform === "linux" && !env.DISPLAY && !env.WAYLAND_DISPLAY;
}
