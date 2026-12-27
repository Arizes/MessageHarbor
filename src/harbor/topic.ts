import type { Row } from './search';
import { local } from './local';

export class TopicRanker {
  private topic = '';
  private scores = new Map<string, number>();
  async rank(
    rows: Row[],
    hits: number[],
    topic: string,
    progress: (done: number, total: number) => void,
    cancelled: () => boolean,
    score = (texts: string[]) => local<number[]>('topic', { topic, texts }),
  ) {
    if (this.topic !== topic) {
      this.topic = topic;
      this.scores = new Map();
    }
    const scores = this.scores;
    const text = (i: number) => rows[i].content.trim().slice(0, 4000);
    const missing = Array.from(new Set(hits.map(text).filter((t) => t && !scores.has(t))));
    for (let j = 0; j < missing.length; j += 32) {
      if (cancelled()) return [];
      progress(j, missing.length);
      const batch = missing.slice(j, j + 32);
      const values = await score(batch);
      if (values.length !== batch.length) throw Error('Incomplete scores. Run the search again.');
      batch.forEach((t, i) => scores.set(t, values[i]));
    }
    const ordered = hits
      .map((i) => ({ i, score: scores.get(text(i)) ?? 0 }))
      .filter((r) => r.score >= 0.5);
    return ordered.sort((a, b) => b.score - a.score).map((r) => r.i);
  }
}
