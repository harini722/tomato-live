// In-memory state (lost on restart). One Node process, so synchronous check+update is atomic.
module.exports = {
  riders: new Map(), restaurants: new Map(), customers: new Map(),
  orders: new Map(), offers: new Map(), idem: new Map(), events: new Set(), streams: new Map(),
};
