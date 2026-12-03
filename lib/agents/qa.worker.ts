/// <reference lib="webworker" />
// Runs the WebLLM engine off the main thread. Loaded only when the student activates WebGPU mode.
import { WebWorkerMLCEngineHandler } from "@mlc-ai/web-llm";

const handler = new WebWorkerMLCEngineHandler();
self.onmessage = (msg: MessageEvent) => {
  handler.onmessage(msg);
};
