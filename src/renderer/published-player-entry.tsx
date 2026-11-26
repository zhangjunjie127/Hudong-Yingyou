import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { PublishedPlayer } from "./published-player.js";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <PublishedPlayer />
  </StrictMode>,
);
