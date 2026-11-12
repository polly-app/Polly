import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../shared/base.css";
import { OfficeScene } from "./OfficeScene";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <OfficeScene />
  </StrictMode>,
);
