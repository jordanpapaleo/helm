// Helm's chats run on Voltron's chat engine (tauri-plugin-voltron-chat): one
// backend and one shared chat store for the app, made on first use. The right
// panel's Chat tool and Settings › Models both read them.
import { type ChatBackend, type ChatStore, createChatStore } from "@jordanpapaleo/voltron-ui/chat";
import { tauriChatBackend } from "@jordanpapaleo/voltron-ui/chat/tauri";

let backend: ChatBackend | null = null;
let store: ChatStore | null = null;

/** The app's chat engine. */
export function chatBackend(): ChatBackend {
  backend ??= tauriChatBackend();
  return backend;
}

/** The app's shared chat store (every view of a chat reads it). */
export function chatStore(): ChatStore {
  store ??= createChatStore(chatBackend());
  return store;
}

/** Tests: drop the engine and store, as an app restart would. */
export function resetChats() {
  store?.dispose();
  store = null;
  backend = null;
}
