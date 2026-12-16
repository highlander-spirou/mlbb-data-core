import { createStore, type StoreApi } from "zustand/vanilla";
import {
  serverSendSchema,
  type TServerSendSchema,
  type TGameChangeEvent,
} from "mlbb-schema";

export interface DataState {
  game: {
    banTurn: number;
  };
}

const initialState: DataState = {
  game: {
    banTurn: 0,
  },
};

type GameChangeData = TGameChangeEvent["data"];

type GameChangeHandlerMap = {
  [K in GameChangeData["key"]]: (
    value: Extract<GameChangeData, { key: K }>["value"],
    set: StoreApi<DataState>["setState"]
  ) => void;
};

const gameChangeHandlers = {
  banTurn: (value, set) => {
    set((state) => ({
      game: {
        ...state.game,
        banTurn: value,
      },
    }));
  },
} satisfies GameChangeHandlerMap;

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
  private readonly store: StoreApi<DataState>;
  private readonly socket: WebSocket;
  private readonly reconcileUrl: string;

  constructor(websocketUrl: string, reconcileUrl: string) {
    this.store = createStore<DataState>(() => initialState);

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
        this.handleGameChange(event.data);
        break;
    }
  }

  private handleGameChange(data: GameChangeData) {
    switch (data.key) {
      case "banTurn":
        gameChangeHandlers.banTurn(data.value, this.store.setState);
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