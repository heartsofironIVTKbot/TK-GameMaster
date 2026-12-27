/**
 * Players whose Discord account on the event's roster isn't the one they use
 * on TommyKay's server: roster id → that account. Only for showing them (their
 * picture and Discord card). The roster, the draft's receipts and the bets
 * keep the id the event was made with.
 */
const SHOWN_AS: Record<string, string> = {
  "333705352413577226": "541087367184908288", // Sejozwak
};

export const shownAccount = (id: string): string => SHOWN_AS[id] ?? id;
