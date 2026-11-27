/** Concurrent callers share a durable flush; changes during a write trigger one more snapshot. */
export class CoalescingCheckpoint {
  #version = 0;
  #persisted = 0;
  #pending = null;
  constructor(write) { this.write = write; }
  changed() {
    this.#version++;
    if (this.#pending) return this.#pending;
    this.#pending = (async () => {
      while (this.#persisted < this.#version) {
        const version = this.#version;
        await this.write();
        this.#persisted = version;
      }
    })().finally(() => { this.#pending = null; });
    return this.#pending;
  }
}
