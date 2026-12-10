import { createRoot } from "react-dom/client";
import WorkstationTerminal from "@/components/terminal/WorkstationTerminal";

import { LocalOperatorConsole } from "@/components/terminal/LocalOperatorConsole";

const terminal = document.getElementById("terminal");
if (terminal) createRoot(terminal).render(window.location.pathname === "/operator" ? <LocalOperatorConsole /> : <WorkstationTerminal />);
