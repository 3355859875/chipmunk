import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { applyTheme } from "./prefs";
import { SessionProvider } from "./session";
import { ThemeRoot } from "./theme";
import "./styles.css";

applyTheme();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeRoot>
      <SessionProvider>
        <App />
      </SessionProvider>
    </ThemeRoot>
  </StrictMode>,
);
