// Minimal ubus-over-websocket JSON-RPC client, matching the router's own protocol
// (reverse-engineered from the router's 01-juci.js: RevoRPC).

class RouterRPC {
  constructor() {
    this.ws = null;
    this.seq = 1;
    this.sid = "00000000000000000000000000000000";
    this.pending = {};
    this.connected = false;
    this.onEvent = null; // optional (method, params) => void
    this.onDisconnected = null; // optional () => void, fired once per unexpected drop
    this._keepAliveTimer = null;
  }

  connect(url) {
    return new Promise((resolve, reject) => {
      let settled = false;
      this.ws = new WebSocket(url);
      this.ws.onopen = () => {
        this.connected = true;
        settled = true;
        this._startKeepAlive();
        resolve();
      };
      this.ws.onerror = (e) => {
        if (!settled) { settled = true; reject(new Error("WebSocket error (see browser console for detail)")); }
      };
      this.ws.onclose = () => {
        const wasConnected = this.connected;
        this.connected = false;
        this._stopKeepAlive();
        if (!settled) { settled = true; reject(new Error("WebSocket closed before it opened")); }
        else if (wasConnected && this.onDisconnected) this.onDisconnected();
      };
      this.ws.onmessage = (ev) => this._onMessage(ev.data);
    });
  }

  disconnect() {
    this._stopKeepAlive();
    try { this.ws && this.ws.close(); } catch (e) {}
    this.connected = false;
  }

  // The router's own JUCI client pings the socket every 20s (an empty frame)
  // to stop the server from treating the connection as idle. Without this,
  // the WebSocket gets dropped after roughly a minute of no traffic -- every
  // page load after that silently fails with "not connected".
  _startKeepAlive() {
    this._stopKeepAlive();
    this._keepAliveTimer = setInterval(() => {
      if (this.connected && this.ws && this.ws.readyState === WebSocket.OPEN) {
        try { this.ws.send(""); } catch (e) {}
      }
    }, 20000);
  }
  _stopKeepAlive() {
    if (this._keepAliveTimer) { clearInterval(this._keepAliveTimer); this._keepAliveTimer = null; }
  }

  _onMessage(data) {
    let msg;
    try { msg = JSON.parse(data); } catch (e) { return; }
    if (!msg.jsonrpc || msg.jsonrpc !== "2.0") return;
    if (msg.id && this.pending[msg.id]) {
      const p = this.pending[msg.id];
      delete this.pending[msg.id];
      clearTimeout(p.timer);
      if (msg.error !== undefined) p.reject(msg.error);
      else p.resolve(msg.result);
    } else if (!msg.id && msg.method && msg.params && this.onEvent) {
      this.onEvent(msg.method, msg.params);
    }
  }

  _request(method, params, timeoutMs) {
    if (!this.connected) return Promise.reject(new Error("not connected"));
    const id = this.seq++;
    const payload = JSON.stringify({ jsonrpc: "2.0", id, method, params: params || [] });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        delete this.pending[id];
        reject(new Error("request timed out: " + method));
      }, timeoutMs || 15000);
      this.pending[id] = { resolve, reject, timer };
      try {
        this.ws.send(payload);
      } catch (e) {
        clearTimeout(timer);
        delete this.pending[id];
        reject(e);
      }
    });
  }

  challenge(username) {
    return this._request("challenge", [username]);
  }

  async login(username, password) {
    const resp = await this.challenge(username);
    // resp: { token, salt }
    const r = loginResponse(password, resp.salt, resp.token); // from crypto.js
    const result = await this._request("login", [username, r.response, r.challenge]);
    if (result && result.success) {
      this.sid = result.success;
      return true;
    }
    throw new Error((result && result.error) || "login failed");
  }

  logout() {
    return this._request("logout", [this.sid]);
  }

  list() {
    return this._request("list", [this.sid || "", "*"]);
  }

  call(object, method, data) {
    return this._request("call", [this.sid, object, method, data || {}], 30000).then((r) => {
      if (r && r.parse_this_json) {
        try { return JSON.parse(r.parse_this_json); } catch (e) { return r; }
      }
      return r;
    });
  }
}
