import { createStore } from "zustand/vanilla";
import type {
  TGameChangeEvent,
} from "mlbb-schema";

export interface CampState {
  score: number; lords: number; towers: number; tortoises: number; gold: number;
}

export interface PlayerState {
  pickId: number
  level: number | null
  spell?: number | null
  dmgTaken: number
  dmgDealt: number
  heal: number
  towerDmg: number
  reviveCooldown: number
  ultCooldown: number
  spellCooldown: number
  isDead: boolean
  kills: number
  deaths: number
  assists: number
  items: number[]
  goldMap: Record<string, number>
  cc: number
  maxHp: number
  hp: number
  maxMp: number
  mp: number
}

export type StoreCampChange = {
  [K in keyof CampState]: { campId: 0 | 1; gameTime: number; key: K; value: CampState[K] }
}[keyof CampState];

export type StorePlayerChange = {
  [K in keyof PlayerState]: { playerName: string; key: K; value: PlayerState[K] }
}[keyof PlayerState];

export interface CampGoldPoint {
  gameTime: number;
  gold: [number | null, number | null];
}

export interface DataState {
  serverUrl: string;
  getChampionAvatar: (id: number) => string;
  game: {
    banTurn: number;
    banList: [number[], number[]];
    pickTurn: number;
  };
  players: Record<string, PlayerState>;
  playerRoles: Record<string, string>;
  camps: [CampState, CampState];
  campGoldHistory: Partial<Record<number, CampGoldPoint>>;
  damageBoard: { gameTime: number; startingDamage: Record<string, number> } | null;
}

function onCampGoldChange(
  history: DataState["campGoldHistory"],
  { campId, gameTime, value }: Extract<StoreCampChange, { key: "gold" }>,
) {
  const second = Math.floor(gameTime);
  const previous = history[second];
  const gold: CampGoldPoint["gold"] = [previous?.gold[0] ?? null, previous?.gold[1] ?? null];
  gold[campId] = value;
  history[second] = { gameTime: second, gold };
}

export function createDataStore(serverUrl: string) {
  const defaultCamp = (): CampState => ({ score: 0, lords: 0, towers: 0, tortoises: 0, gold: 0 });
  const defaultPlayer = (): PlayerState => ({ pickId: 0, level: 0, dmgTaken: 0, dmgDealt: 0, heal: 0, towerDmg: 0, reviveCooldown: 0, ultCooldown: 0, spellCooldown: 0, isDead: false, kills: 0, deaths: 0, assists: 0, items: [], goldMap: {}, cc: 0, maxHp: 0, hp: 0, maxMp: 0, mp: 0 });
  const store = createStore<DataState>(() => ({
    serverUrl,
    getChampionAvatar: (id) => `${serverUrl}/champions/${id}/avatar`,
    game: { banTurn: 0, banList: [[], []], pickTurn: 0 },
    players: Object.create(null), playerRoles: Object.create(null), camps: [defaultCamp(), defaultCamp()],
    campGoldHistory: {}, damageBoard: null,
  }));
  return {
    store,

    initializeMatch(players: readonly { name: string; role: string }[]) {
      const playerRoles: Record<string, string> = Object.create(null);
      const playerState: Record<string, PlayerState> = Object.create(null);
      for (const player of players) { playerRoles[player.name] = player.role; playerState[player.name] = defaultPlayer(); }
      store.setState({ playerRoles, players: playerState, camps: [defaultCamp(), defaultCamp()], campGoldHistory: {} });
    },

    applyGameChange({ key, value }: TGameChangeEvent["data"]) {
      store.setState(({ game }) => ({ game: { ...game, [key]: value } }));
    },

    applyDamageBoardChange(event: { active: true; gameTime: number; startingDamage: Record<string, number> } | { active: false }) {
      store.setState({ damageBoard: event.active
        ? { gameTime: event.gameTime, startingDamage: { ...event.startingDamage } }
        : null });
    },

    applyCampChanges(changes: readonly StoreCampChange[]) {
      if (changes.length === 0) return;
      const state = store.getState();
      const camps: DataState["camps"] = [
        { ...state.camps[0] },
        { ...state.camps[1] },
      ];
      let campGoldHistory = state.campGoldHistory;
      for (const change of changes) {
        const { campId, key, value } = change;
        camps[campId][key] = value;
        if (change.key === "gold") {
          if (campGoldHistory === state.campGoldHistory) campGoldHistory = { ...campGoldHistory };
          onCampGoldChange(campGoldHistory, change);
        }
      }
      store.setState({ camps, campGoldHistory });
    },

    applyPlayerChanges(changes: readonly StorePlayerChange[]) {
      if (changes.length === 0) return;
      const players: DataState["players"] = Object.assign(
        Object.create(null),
        store.getState().players,
      );
      for (const { playerName, key, value } of changes) {
        players[playerName] = { ...(players[playerName] ?? defaultPlayer()), [key]: value };
      }
      store.setState({ players });
    },

    applyPickChanges(changes: readonly { name: string; pick: number }[]) {
      if (changes.length === 0) return;
      const players: DataState["players"] = Object.assign(Object.create(null), store.getState().players);
      for (const { name, pick } of changes) {
        if (!players[name]) continue;
        players[name] = { ...players[name], pickId: pick };
      }
      store.setState({ players });
    },
  };
}
