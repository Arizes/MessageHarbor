import type { PackageMessage } from '../features/package/packageTypes';

export interface Row extends PackageMessage {
  channel: string;
  label: string;
  guild?: string;
  author?: string;
}
export interface Query {
  text: string;
  channel: string;
  files: boolean;
  examples: number[];
  author?: string;
  topic?: string;
}

function terms(text: string) {
  return new Set(
    text
      .normalize('NFKC')
      .toLowerCase()
      .match(/[\p{L}\p{N}_][\p{L}\p{M}\p{N}_]*/gu) ?? [],
  );
}

export class Archive {
  private postings = new Map<string, number[]>();
  private all: number[];
  private authors = new Map<string, number[]>();
  constructor(readonly rows: Row[]) {
    this.all = rows.map((_, i) => i);
    rows.forEach(({ content, author }, i) => {
      if (author) {
        const list = this.authors.get(author);
        if (list) list.push(i);
        else this.authors.set(author, [i]);
      }
      for (const word of terms(content)) {
        const list = this.postings.get(word);
        if (list) list.push(i);
        else this.postings.set(word, [i]);
      }
    });
  }

  search({ text, channel, files, examples, author }: Query) {
    const words = terms(text);
    const lists = Array.from(words, (term) => this.postings.get(term) ?? []);
    if (author) lists.push(this.authors.get(author.trim()) ?? []);
    lists.sort((a, b) => a.length - b.length);
    let hits = lists.shift() ?? this.all;
    for (const list of lists) {
      if (!hits.length) break;
      let j = 0;
      hits = hits.filter((i) => {
        while (list[j] < i) j++;
        return list[j] === i;
      });
    }
    const literals = text
      .normalize('NFKC')
      .toLowerCase()
      .split(/\s+/)
      .filter((part) => /[^\p{L}\p{M}\p{N}_]/u.test(part));
    if (channel || files || literals.length) {
      hits = hits.filter((i) => {
        const row = this.rows[i];
        return (
          (!channel || row.channel === channel) &&
          (!files || row.attachments.length) &&
          literals.every((part) => row.content.normalize('NFKC').toLowerCase().includes(part))
        );
      });
    }
    if (!examples.length) return hits;

    // Bernoulli naive Bayes log odds for words present in the examples.
    // The prior and absent-word baseline are constant across candidates.
    const positive = new Set(examples);
    const counts = new Map<string, number>();
    for (const i of positive) {
      for (const word of terms(this.rows[i].content)) counts.set(word, (counts.get(word) ?? 0) + 1);
    }
    const scores = new Float64Array(this.rows.length);
    for (const [word, yes] of counts) {
      const list = this.postings.get(word)!;
      const no = list.length - yes;
      const weight = Math.log(
        ((yes + 1) * (this.rows.length - positive.size - no + 1)) /
          ((positive.size - yes + 1) * (no + 1)),
      );
      for (const i of list) scores[i] += weight;
    }
    return hits
      .filter((i) => !positive.has(i) && scores[i] > 0)
      .sort((a, b) => scores[b] - scores[a]);
  }
}
