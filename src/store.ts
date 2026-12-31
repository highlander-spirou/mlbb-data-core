import { createStore } from "zustand/vanilla";
import type {
  TGameChangeEvent,
  TGameSync,
  TPlayerOneTimeData,
  TObjectiveMilestone,
  TPlayerChange,
  ReconcileState,
  Panel,
  LastBanPick,
  TPickChange,
} from "mlbb-schema";

export interface CampState {
  score: number; lords: number; towers: number; tortoises: number; gold: number;
}

export interface PlayerState {
  pickId: number
  level: number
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

export interface CampGoldPoint {
  gameTime: number;
  gold: [number | null, number | null];
}

export interface DataState extends ReconcileState, TGameSync {
  isSwap: boolean;
  lastBanPick: LastBanPick | null;
  panels: Panel[];
  serverUrl: string;
  getChampionAvatar: (id: number, aspect: "square" | "round" | "portrait" | "landscape") => Promise<string>;
  getItemImg: (id: number) => Promise<string>;
  game: {
    banTurn: number;
    banList: [number[], number[]];
    pickTurn: number;
    pickByOrder: [number[], number[]];
    pickByName: boolean;
  };
  players: Record<string, PlayerState>;
  playerRoles: Record<string, string>;
  playerOneTimeData: Record<string, TPlayerOneTimeData>;
  playerCamps: Partial<Record<string, 0 | 1>>;
  camps: [CampState, CampState];
  campGoldHistory: Partial<Record<number, CampGoldPoint>>;
  objectiveMilestones: TObjectiveMilestone[];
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
  const defaultGameSync: TGameSync = { gameTime: 0, mapType: 0, state: "ban" };
  const defaultGame = (): DataState["game"] => ({
    banTurn: 0, banList: [[], []], pickTurn: 0, pickByOrder: [[], []], pickByName: false,
  });
  let lastDraftBySide: LastBanPick | null = null;
  function draftForTeams(isSwap: boolean): LastBanPick | null {
    if (!lastDraftBySide || !isSwap) return lastDraftBySide;
    const { lastBans, lastPicks } = lastDraftBySide;
    return {
      ...lastDraftBySide,
      lastBans: [lastBans[1], lastBans[0]],
      lastPicks: [lastPicks[1], lastPicks[0]],
    };
  }

  const defaultCamp = (): CampState => ({ score: 0, lords: 0, towers: 0, tortoises: 0, gold: 0 });
  const defaultPlayer = (): PlayerState => ({ pickId: 0, level: 0, dmgTaken: 0, dmgDealt: 0, heal: 0, towerDmg: 0, reviveCooldown: 0, ultCooldown: 0, spellCooldown: 0, isDead: false, kills: 0, deaths: 0, assists: 0, items: [], goldMap: {}, cc: 0, maxHp: 0, hp: 0, maxMp: 0, mp: 0 });
  const store = createStore<DataState>(() => ({
    ...defaultGameSync,
    isSwap: false,
    lastBanPick: null,
    serverUrl,
    getChampionAvatar: (id, aspect) => fetch(`${serverUrl}/media/champions/avatar`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, aspect }) }).then(response => response.blob()).then(URL.createObjectURL),
    getItemImg: (id) => fetch(`${serverUrl}/media/items/image`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(id) }).then(response => response.blob()).then(URL.createObjectURL),
    game: defaultGame(),
    players: Object.create(null), playerRoles: Object.create(null), camps: [defaultCamp(), defaultCamp()],
    playerCamps: Object.create(null),
    playerOneTimeData: Object.create(null),
      campGoldHistory: {}, objectiveMilestones: [], damageBoard: null, panels: [], bottomLayouts: [], bottomLayoutControl: { visible: false, layoutId: null },
  }));
  return {
    store,

    applyLastBanPick(draft: LastBanPick) {
      lastDraftBySide = draft;
      store.setState(({ isSwap }) => ({ lastBanPick: draftForTeams(isSwap) }));
    },

    applySideSwap(isSwap: boolean) {
      store.setState({ isSwap, lastBanPick: draftForTeams(isSwap) });
    },

    initializeMatch(players: readonly { name: string; role: string }[], resetGameSync = true) {
      const playerRoles: Record<string, string> = Object.create(null);
      const playerState: Record<string, PlayerState> = Object.create(null);
      for (const player of players) { playerRoles[player.name] = player.role; playerState[player.name] = defaultPlayer(); }
      store.setState({
        ...(resetGameSync ? defaultGameSync : {}),
        playerRoles, playerCamps: Object.create(null), players: playerState,
        playerOneTimeData: Object.create(null), camps: [defaultCamp(), defaultCamp()],
        campGoldHistory: {}, objectiveMilestones: [], game: defaultGame(),
      });
    },

    applyPlayerOneTimeData(data: Record<string, TPlayerOneTimeData>) {
      store.setState(({ playerOneTimeData, players }) => {
        const nextOneTimeData: DataState["playerOneTimeData"] = Object.assign(Object.create(null), playerOneTimeData);
        const nextPlayers: DataState["players"] = Object.assign(Object.create(null), players);
        for (const [name, value] of Object.entries(data)) {
          if (Object.hasOwn(nextOneTimeData, name)) continue;
          nextOneTimeData[name] = value;
          nextPlayers[name] = { ...(nextPlayers[name] ?? defaultPlayer()), spell: value.spell };
        }
        return { playerOneTimeData: nextOneTimeData, players: nextPlayers };
      });
    },

    appendObjectiveMilestones(milestones: readonly TObjectiveMilestone[]) {
      if (milestones.length === 0) return;
      store.setState(({ objectiveMilestones }) => ({ objectiveMilestones: [...objectiveMilestones, ...milestones] }));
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

    applyPlayerChanges(changes: readonly TPlayerChange[]) {
      if (changes.length === 0) return
      const players: DataState["players"] = Object.assign(
        Object.create(null),
        store.getState().players,
      )
      for (const { playerName, key, value } of changes) {
        players[playerName] = { ...(players[playerName] ?? defaultPlayer()), [key]: value }
      }
      store.setState({ players })
    },

    applyPickChanges(changes: readonly TPickChange[]) {
      if (changes.length === 0) return;
      const state = store.getState();
      const players: DataState["players"] = Object.assign(Object.create(null), state.players);
      const playerCamps: DataState["playerCamps"] = Object.assign(Object.create(null), state.playerCamps);
      for (const { name, pick, campId } of changes) {
        players[name] = { ...(players[name] ?? defaultPlayer()), pickId: pick };
        if (campId !== undefined) playerCamps[name] = campId;
      }
      store.setState({ players, playerCamps, game: { ...state.game, pickByName: true, pickTurn: 0 } });
    },
  };
}
