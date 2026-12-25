/* Axdio — The planet: what one hears besides the music. */
export class Sound {
  constructor(w) { this.w = w; }
  open() {}
  frame() {}
  play() {}
  loop() { return { set() {}, stop() {} }; }
  ui() {}
  dispose() {}
}
