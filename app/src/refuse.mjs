// A "no" with a plain reason, meant to be shown on the glasses.
export class Refuse extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
