import { createRoot } from "react-dom/client";
import WorkstationTerminal from "@/components/terminal/WorkstationTerminal";

import { LocalOperatorConsole } from "@/components/terminal/LocalOperatorConsole";

const terminal = document.getElementById("terminal");
if (terminal) {
  const basePath = terminal.dataset.basePath ?? "";
  const isOperator = window.location.pathname === `${basePath}/operator`;
  createRoot(terminal).render(isOperator
    ? <LocalOperatorConsole basePath={basePath} />
    : <WorkstationTerminal basePath={basePath} />);
}
