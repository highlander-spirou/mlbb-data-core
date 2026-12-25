import type { StoreApi } from "zustand/vanilla";
import { serverSendSchema, type TServerSendSchema } from "mlbb-schema";
import { createDataStore, type DataState, type StoreCampChange, type StorePlayerChange } from "./src/store.js";

export type { CampGoldPoint, DataState } from "./src/store.js";

async function fetchReconcileData(
  url: string
): Promise<Partial<DataState>> {
  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(
      `Reconcile request failed: ${response.status} ${response.statusText}`
    );
  }

  return response.json();
}

export class DataCore {
  private readonly dataStore = createDataStore();
  private readonly store = this.dataStore.store;
  private readonly socket: WebSocket;
  private readonly reconcileUrl: string;

  constructor(websocketUrl: string, reconcileUrl: string) {
    this.reconcileUrl = reconcileUrl;
    this.socket = new WebSocket(websocketUrl);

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
    try {
      const data = await fetchReconcileData(this.reconcileUrl);

      this.store.setState((state) => ({
        game: {
          ...state.game,
          ...data.game,
        },
      }));
    } catch (error) {
      console.error("[DataCore] Reconciliation failed:", error);
    }
  }

  private dispatch(event: TServerSendSchema) {
    switch (event.eventType) {
      case "game_change":
        this.dataStore.applyGameChange(event.data);
        break;
      case "match_created":
        this.dataStore.initializeMatch(event.data.players);
        break;
      case "camp_change":
        this.dataStore.applyCampChanges(event.data as StoreCampChange[]);
        break;
      case "player_change":
        this.dataStore.applyPlayerChanges(event.data.map(({ playerName, key, value }) => ({
          playerName,
          key,
          value,
        })) as StorePlayerChange[]);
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

  subscribe(
    callback: (state: DataState, previousState: DataState) => void
  ): () => void {
    return this.store.subscribe(callback);
  }

  getStore(): StoreApi<DataState> {
    return this.store;
  }

  disconnect() {
    this.socket.removeEventListener("open", this.handleOpen);
    this.socket.removeEventListener("message", this.handleMessage);
    this.socket.removeEventListener("error", this.handleError);
    this.socket.close();
  }
}
