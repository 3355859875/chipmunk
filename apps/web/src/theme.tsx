import { App as AntApp, ConfigProvider, theme } from "antd";
import enUS from "antd/locale/en_US";
import zhCN from "antd/locale/zh_CN";
import { type ReactNode, useSyncExternalStore } from "react";
import { usePrefs } from "./prefs";

// Chestnut is the one accent (ADR 0007); everything else stays neutral.
export const ACCENT = { light: "#b4561f", dark: "#e08a4f" };

const media = matchMedia("(prefers-color-scheme: dark)");
const subscribe = (l: () => void) => (media.addEventListener("change", l), () => media.removeEventListener("change", l));

/** Whether the page is dark right now: the setting, or the system when it follows the system. */
export function useDark(): boolean {
  const { theme: t } = usePrefs();
  const system = useSyncExternalStore(subscribe, () => media.matches);
  return t === "dark" || (t === "system" && system);
}

export function ThemeRoot({ children }: { children: ReactNode }) {
  const dark = useDark();
  const { lang } = usePrefs();
  return (
    <ConfigProvider
      locale={lang === "zh" ? zhCN : enUS}
      theme={{
        algorithm: dark ? theme.darkAlgorithm : theme.defaultAlgorithm,
        token: {
          colorPrimary: dark ? ACCENT.dark : ACCENT.light,
          colorLink: dark ? ACCENT.dark : ACCENT.light,
          borderRadius: 8,
          fontFamily: `-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Segoe UI", system-ui, sans-serif`,
        },
        components: {
          Layout: { headerHeight: 56, headerPadding: "0 20px", siderBg: dark ? "#141414" : "#ffffff", headerBg: dark ? "#141414" : "#ffffff", bodyBg: dark ? "#000000" : "#f5f5f5" },
          Menu: { itemBg: "transparent" },
        },
      }}
    >
      <AntApp>{children}</AntApp>
    </ConfigProvider>
  );
}
