import type { StoreApi } from "zustand/vanilla";
import { reconcileSchema, serverSendSchema, type TServerSendSchema } from "mlbb-schema";
import { createDataStore, type DataState, type StoreCampChange } from "./src/store.js";

export type { CampGoldPoint, DataState } from "./src/store.js";
export type { TObjectiveMilestone } from "mlbb-schema";
export { pickOrder } from "mlbb-schema";

export interface BanPickStat {
  id: number;
  name: string;
  bans: number;
  picks: number;
  wins: number;
}

async function fetchReconcileData(
  url: string
) {
  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(
      `Reconcile request failed: ${response.status} ${response.statusText}`
    );
  }

  return reconcileSchema.parse(await response.json());
}

export class DataCore {
  private readonly dataStore: ReturnType<typeof createDataStore>;
  private readonly store: StoreApi<DataState>;
  private readonly socket: WebSocket;
  private readonly reconcileUrl: string;
  private layoutVersion = 0;

  constructor(baseUrl: string) {
    const httpUrl = `http://${baseUrl}`;
    this.dataStore = createDataStore(httpUrl);
    this.store = this.dataStore.store;
    this.reconcileUrl = `${httpUrl}/reconcile`;
    this.socket = new WebSocket(`ws://${baseUrl}/ws`);

    this.socket.addEventListener("open", this.handleOpen);
    this.socket.addEventListener("message", this.handleMessage);
    this.socket.addEventListener("error", this.handleError);
  }

  private handleOpen = () => {
    void this.reconcile();
  };

  private handleMessage = (message: MessageEvent) => {
    try {
      const raw = JSON.parse(message.data);
      const result = serverSendSchema.safeParse(raw);

      if (!result.success) {
        console.error("[DataCore] Invalid server event:", result.error);
        return;
      }

      this.dispatch(result.data);
    } catch (error) {
      console.error("[DataCore] Failed to process message:", error);
    }
  };

  private handleError = (event: Event) => {
    console.error("[DataCore] WebSocket error:", event);
  };

  private async reconcile() {
    const version = ++this.layoutVersion;
    try {
      const data = await fetchReconcileData(this.reconcileUrl);

      if (version === this.layoutVersion) this.store.setState(data);
    } catch (error) {
      console.error("[DataCore] Reconciliation failed:", error);
    }
  }

  private dispatch(event: TServerSendSchema) {
    switch (event.eventType) {
      case "last_ban_pick":
        this.dataStore.applyLastBanPick(event.data);
        break;
      case "side_swap":
        this.dataStore.applySideSwap(event.data.isSwap);
        break;
      case "bottom_layout":
        this.layoutVersion++;
        this.store.setState(event.data);
        break;
      case "panels":
        this.store.setState(event.data);
        break;
      case "game_change":
        this.dataStore.applyGameChange(event.data);
        break;
      case "match_created":
        this.dataStore.initializeMatch(event.data.players);
        break;
      case "game_sync":
      case "game_clock":
        this.store.setState(event.data);
        break;
      case "player_roster":
        this.dataStore.initializeMatch(event.data.players, false);
        break;
      case "player_one_time":
        this.dataStore.applyPlayerOneTimeData(event.data);
        break;
      case "camp_change":
        this.dataStore.applyCampChanges(event.data as StoreCampChange[]);
        break;
      case "objective_milestones":
        this.dataStore.appendObjectiveMilestones(event.data);
        break;
      case "player_change":
        this.dataStore.applyPlayerChanges(event.data);
        break;
      case "damage_board":
        this.dataStore.applyDamageBoardChange(event);
        break;
      case "pick_change":
        this.dataStore.applyPickChanges(event.data);
        break;
    }
  }

  getState(): DataState {
    return this.store.getState();
  }

  getChampionAvatar(id: number, aspect: "square" | "round" | "portrait" | "landscape"): Promise<string> {
    return this.store.getState().getChampionAvatar(id, aspect);
  }

  async getBanPickStat(id: number): Promise<BanPickStat> {
    const response = await fetch(`${this.getState().serverUrl}/champions/${id}`);
    if (!response.ok) throw new Error(`Ban/pick stat request failed: ${response.status}`);
    return response.json();
  }

  subscribe(
    callback: (state: DataState, previousState: DataState) => void
  ): () => void {
    return this.store.subscribe(callback);
  }

  getStore(): StoreApi<DataState> {
    return this.store;
  }

  disconnect() {
    this.layoutVersion++;
    this.socket.removeEventListener("open", this.handleOpen)
    this.socket.removeEventListener("message", this.handleMessage)
    this.socket.removeEventListener("error", this.handleError)
    this.socket.close()
  }
}
