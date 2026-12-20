import { createContext, useContext } from "react";

type QuickAssignContext = { open: () => void };

export const QuickAssignCtx = createContext<QuickAssignContext>({ open: () => undefined });

/** Opens the Quick Assign drawer from anywhere inside the staff layout. */
export const useQuickAssign = () => useContext(QuickAssignCtx);
