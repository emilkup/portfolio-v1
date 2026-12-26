import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { FullscreenSite } from "./fullscreen-site";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <FullscreenSite />
  </StrictMode>,
);
