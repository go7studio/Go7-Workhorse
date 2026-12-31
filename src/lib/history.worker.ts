import { HistoryIndex, type IndexRequest } from "./history-index";

const index = new HistoryIndex();
self.onmessage = (event: MessageEvent<IndexRequest>) => {
  index.accept(event.data, reply => self.postMessage(reply));
};
