export type AnswerRequest = { engine: string; prompt: string; country: string; city: string | null; language: string; tag: string };
export type Cited = { url: string; title: string; position: number };
export type ShownProduct = { title: string; position: number; price: number | null; currency: string | null; merchant: string | null; url: string | null; query: string | null };
export type ShownAd = { title: string; snippet: string | null; url: string | null; domain: string | null; advertiser: string | null; shown: boolean };
export type ShownPlace = { name: string; position: number; address: string | null; rating: number | null; url: string | null };
/** A forum or video page Google ranks for the question, whether or not the AI answer used it. */
export type Thread = { url: string; title: string; snippet: string | null; rank: number; channel: string };
export type Answer = {
  engine: string;
  surface: "API" | "Interface";
  model: string | null;
  country: string;
  language: string;
  answeredAt: string;
  text: string;
  markdown: string;
  citations: Cited[];
  fanout: string[];
  products: ShownProduct[];
  ads: ShownAd[];
  places: ShownPlace[];
  threads?: Thread[];
  features: string[];
  /** False when the search ran but the engine showed no AI answer. That is a finding, not a failure. */
  hasAnswer: boolean;
  costUsd: number;
};
export type Submitted = { tag: string; costUsd: number } & ({ taskId: string } | { answer: Answer } | { error: string; retry: boolean });
export type Polled = { state: "waiting" } | { state: "done"; answer: Answer } | { state: "failed"; error: string; retry: boolean };
export type Queue = "standard" | "live";
export type Capabilities = { surface: "API" | "Interface"; queues: Queue[]; city: boolean; citations: boolean; fanout: boolean; products: boolean; ads: boolean };

export interface AnswerProvider {
  id: string;
  ready(): boolean;
  capabilities(engine: string): Capabilities;
  estimateCost(engine: string, queue: Queue): number;
  /** Standard queue returns task IDs to poll. Live, and engines that answer at once, return the answer. */
  submit(requests: AnswerRequest[], queue: Queue): Promise<Submitted[]>;
  poll(engine: string, taskId: string, request: AnswerRequest): Promise<Polled>;
  normalise(engine: string, raw: any, request: AnswerRequest): Answer;
}
