"use client";
import { createContext, useContext } from "react";

export type CardPreviewGroupContextValue = Readonly<{
  openCard: (printingId: string) => void;
}>;

export const CardPreviewGroupContext = createContext<CardPreviewGroupContextValue | null>(null);

export function useCardPreviewGroup(): CardPreviewGroupContextValue | null {
  return useContext(CardPreviewGroupContext);
}
