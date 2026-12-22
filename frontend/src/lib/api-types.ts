/** Types du contrat d'API (README section 6), communs aux modes `server` et `local`. */

// ---------- types ----------

export type User = {
  id: number;
  email: string;
  username: string;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
};

export type Pokemon = {
  id: number;
  slug: string;
  image: string;
  name: string;
  types: string[];
  region: string;
  legendary: boolean;
  mythical: boolean;
  /** rareté 1-100 du Pokédex ; null tant que la région n'est pas équilibrée */
  rarity: number | null;
};

export type OwnedPokemon = {
  pokemonId: number;
  /** niveau (serveur) : plus affiché, remplacé par « ×captureCount » */
  level: number;
  captureCount: number;
  favoriteSlot: number | null;
  firstCapturedAt: string;
  lastCapturedAt: string;
};

export type Favorite = {
  favoriteSlot?: number | null;
  level: number;
  /** nombre de captures (affiché « ×N ») ; absent en mode serveur pour l'instant */
  captureCount?: number;
  pokemon: Pokemon;
};

/** accessoire posé sur l'avatar : x/y = centre, en % de l'avatar */
export type AvatarCosmetic = { id: string; x: number; y: number; back: boolean };

export type UserStats = {
  totalMinutes: number;
  sessions: number;
  captures: number;
  species: number;
  legendaries: number;
  mythicals: number;
};

export type Profile = {
  id: number;
  username: string;
  email: string;
  createdAt: string;
  lastLoginAt: string | null;
  titleNoun: string | null;
  titleAdjective: string | null;
  title: string;
  favoriteRegion: string | null;
  weeklyGoalMinutes: number;
  /** jours travaillés, en numéros ISO (1 = lundi … 7 = dimanche) */
  workDays: number[];
  /** jours de travail d'affilée ; les jours de repos (hors workDays) ne comptent pas */
  streakDays: number;
  /** objectif hebdo déjà atteint cette semaine */
  weeklyGoalMet: boolean;
  avatarPokemon: Pokemon | null;
  avatarColor: string | null;
  avatarCosmetics: AvatarCosmetic[];
  stats: UserStats;
  favorites: Favorite[];
};

export type TitleWord = {
  id: string;
  kind: "noun" | "adjective";
  label: string;
  requires: { stat: keyof UserStats; min: number } | null;
  unlocked: boolean;
};

export type Theme = {
  id: number;
  name: string;
  color: string;
  emoji: string;
  weeklyGoalMinutes: number | null;
  createdAt: string;
};

export type ThemeInput = Pick<Theme, "name" | "color" | "emoji"> & {
  weeklyGoalMinutes?: number | null;
};

export type SessionStatus = "RUNNING" | "PAUSED" | "COMPLETED" | "ABANDONED";

export type SessionCapture = {
  id: number;
  pokemonId: number;
  isNew: boolean;
  levelAfter: number;
  /** nombre de captures de ce Pokémon après celle-ci (« ×N ») ; absent en mode serveur pour l'instant */
  countAfter?: number;
  capturedAt: string;
  /** probabilité (0-1) de tirer ce Pokémon, bonus de série compris ; null pour les anciennes captures */
  dropChance: number | null;
  /** même probabilité sans le bonus de série ; null pour les anciennes captures */
  baseDropChance: number | null;
  pokemon: Pokemon;
};

export type WorkSession = {
  id: number;
  themeId: number | null;
  region: string;
  plannedMinutes: number;
  status: SessionStatus;
  startedAt: string;
  pausedAt: string | null;
  pausedMs: number;
  endedAt: string | null;
  /** série de jours utilisée pour le tirage ; null si pas terminée ou terminée avant ce champ */
  streakDays: number | null;
  /** temps effectif écoulé (pauses exclues) au moment de la réponse */
  elapsedMs: number;
  theme: Theme | null;
  captures: SessionCapture[];
};

export type SessionSummary = Omit<WorkSession, "captures" | "elapsedMs"> & {
  _count: { captures: number };
};

export type PublicUser = {
  id: number;
  username: string;
  lastLoginAt: string | null;
  title: string;
  avatarPokemon: Pokemon | null;
  avatarColor: string | null;
  avatarCosmetics: AvatarCosmetic[];
};

export type Friend = PublicUser & {
  favorites: { level: number; pokemon: Pokemon }[];
  lastCapture: { capturedAt: string; pokemon: Pokemon } | null;
};

export type FriendRequest = { id: number; createdAt: string; user: PublicUser };

// ---------- erreurs ----------

export class ApiError extends Error {
  constructor(
    public status: number,
    public messages: string[],
  ) {
    super(messages[0]);
  }
}

export function errorMessage(err: unknown) {
  return err instanceof ApiError ? err.messages.join(" · ") : "Erreur inattendue";
}
