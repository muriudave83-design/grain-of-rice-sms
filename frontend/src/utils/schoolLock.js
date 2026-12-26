/** Same rule as the server: records are locked only when a term is closed and no term is open. */
export const schoolIsLocked = (terms) =>
  terms.some((term) => term.isLocked) && !terms.some((term) => term.isActive !== false && !term.isLocked);
