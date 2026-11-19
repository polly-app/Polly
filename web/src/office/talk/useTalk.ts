import { useSyncExternalStore } from "react";
import { talkStore, type TalkState } from "./talkStore";

export const useTalk = (): TalkState => useSyncExternalStore(talkStore.subscribe, talkStore.get);
