/** `local` (défaut) : données dans l'appareil ; `server` : API NestJS. Figé au build. */
export type DataMode = "local" | "server"

export const DATA_MODE: DataMode = process.env.NEXT_PUBLIC_DATA_MODE === "server" ? "server" : "local"
export const isLocalMode = DATA_MODE === "local"
