/** Client `fetch` vers l'API NestJS (mode `server`, gardé pour le NAS). */
import type {
  AvatarCosmetic,
  Favorite,
  Friend,
  FriendRequest,
  OwnedPokemon,
  Pokemon,
  Profile,
  SessionSummary,
  Theme,
  ThemeInput,
  TitleWord,
  User,
  WorkSession,
} from "@/lib/api-types"
import { ApiError } from "@/lib/api-types"

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

// ---------- client ----------

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      ...init,
      credentials: "include",
      headers: { "Content-Type": "application/json", ...init?.headers },
    });
  } catch {
    throw new ApiError(0, ["Impossible de joindre le serveur"]);
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const message = body?.message ?? "Une erreur est survenue";
    throw new ApiError(res.status, Array.isArray(message) ? message : [message]);
  }
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

const post = <T>(path: string, body?: unknown) =>
  request<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });
const patch = <T>(path: string, body: unknown) =>
  request<T>(path, { method: "PATCH", body: JSON.stringify(body) });
const put = <T>(path: string, body: unknown) =>
  request<T>(path, { method: "PUT", body: JSON.stringify(body) });
const del = <T = void>(path: string) => request<T>(path, { method: "DELETE" });

export const serverAuthApi = {
  login: (email: string, password: string) => post<User>("/auth/login", { email, password }),
  register: (username: string, email: string, password: string) =>
    post<User>("/auth/register", { username, email, password }),
  logout: () => post<void>("/auth/logout"),
  me: () => request<User>("/auth/me"),
};

export const serverApi = {
  pokedex: () => request<Pokemon[]>("/pokemon"),
  regions: () => request<string[]>("/pokemon/regions"),

  profile: () => request<Profile>("/me/profile"),
  updateProfile: (
    data: Partial<
      Pick<Profile, "titleNoun" | "titleAdjective" | "favoriteRegion" | "weeklyGoalMinutes" | "workDays">
    > & { avatarPokemonId?: number | null; avatarColor?: string; avatarCosmetics?: AvatarCosmetic[] },
  ) => patch<Profile>("/me", data),
  titles: () => request<TitleWord[]>("/me/titles"),
  collection: () => request<OwnedPokemon[]>("/me/pokemon"),
  setFavorites: (pokemonIds: number[]) => put<Favorite[]>("/me/favorites", { pokemonIds }),

  themes: () => request<Theme[]>("/themes"),
  createTheme: (data: ThemeInput) => post<Theme>("/themes", data),
  updateTheme: (id: number, data: Partial<ThemeInput>) => patch<Theme>(`/themes/${id}`, data),
  deleteTheme: (id: number) => del(`/themes/${id}`),

  sessions: (from: Date, to: Date) =>
    request<SessionSummary[]>(
      `/sessions?from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`,
    ),
  // Nest renvoie un corps vide pour `null`
  activeSession: () => request<WorkSession | undefined>("/sessions/active").then((s) => s ?? null),
  session: (id: number) => request<WorkSession>(`/sessions/${id}`),
  startSession: (data: { region: string; plannedMinutes: number; themeId?: number }) =>
    post<WorkSession>("/sessions", data),
  /** test (dev uniquement) : session d'1 h déjà terminée, avec captures */
  simulateSession: (data: { region: string; themeId?: number }) =>
    post<WorkSession>("/sessions/simulate", data),
  pauseSession: (id: number) => post<WorkSession>(`/sessions/${id}/pause`),
  resumeSession: (id: number) => post<WorkSession>(`/sessions/${id}/resume`),
  abandonSession: (id: number) => post<WorkSession>(`/sessions/${id}/abandon`),
  completeSession: (id: number) => post<WorkSession>(`/sessions/${id}/complete`),

  friends: () => request<Friend[]>("/friends"),
  friendRequests: () =>
    request<{ incoming: FriendRequest[]; outgoing: FriendRequest[] }>("/friends/requests"),
  sendFriendRequest: (query: string) =>
    post<{ status: "PENDING" | "ACCEPTED"; username: string }>("/friends/requests", { query }),
  acceptFriendRequest: (id: number) => post<void>(`/friends/requests/${id}/accept`),
  declineFriendRequest: (id: number) => del(`/friends/requests/${id}`),
  removeFriend: (userId: number) => del(`/friends/${userId}`),
};
