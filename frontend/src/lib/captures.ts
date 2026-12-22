/**
 * Doublons affichés « ×N » (nombre de captures) au lieu d'un niveau. Le mode
 * serveur ne renvoie pas encore ce nombre : on retombe sur le niveau, qui vaut
 * min(N, 100) côté backend.
 */
export const captureCountLabel = (count: number | undefined, levelFallback: number) =>
  `×${count ?? levelFallback}`
