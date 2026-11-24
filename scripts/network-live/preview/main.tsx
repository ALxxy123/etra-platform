// Isolated UI test harness; never included in platform routes or deployment.
import React from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "../../../apps/web/prototype/index.css";
import { NetworkLiveLabs } from "../../../apps/web/prototype/pages/networkLiveLabs";
const role = new URLSearchParams(location.search).get("role");
createRoot(document.getElementById("root")!).render(
  <BrowserRouter>
    <NetworkLiveLabs staff={role !== "student"} admin={role === "admin"} />
  </BrowserRouter>,
);
