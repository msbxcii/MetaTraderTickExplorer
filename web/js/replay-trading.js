// =============================================================================
// replay-trading.js — v119: Replay Trading (practice trading inside Bar Replay).
// A small in-memory broker fed by the replay 1-second candle stream
// (App:replayCandle). BID = replay price, ASK = BID + fixed spread.
// It answers the same commands and pushes the same feeds (specs / positions /
// history) as the MT5 sync process, so trade-panel.js and trade-lines.js work
// unchanged. A session is one Replay run.
// v269: several accounts per broker; settings and every closed result are saved
// to disk (replay_store.py). Open positions / pending orders are never saved.
// Cost: only works when a position or order exists; UI pushes are throttled.
// =============================================================================
(function () {
  "use strict";

  var App = window.App || (window.App = {});
  var $ = function (id) { return document.getElementById(id); };
  var panel = $("trade-panel");
  if (!panel) return;
  function T() { return App.Trade; }

  var PT = { 2: "BUY LIMIT", 3: "SELL LIMIT", 4: "BUY STOP", 5: "SELL STOP" };
  var DAY = 86400;

  // ---- per-symbol cached broker specs (inside the trade settings) ----------
  function cfg() {
    var st = T() ? T().settings() : {};
    if (!st.replay || typeof st.replay !== "object") st.replay = {};
    var r = st.replay;
    if (!r.base) r.base = {};
    return r;
  }

  // ---- v269: accounts (cached here, written through to disk) ---------------
  function newAccount(name, from) {
    var f = from || {};
    return { id: hex8(), name: name, balance: f.balance != null ? f.balance : 10000, lev: f.lev != null ? f.lev : 50,   // "" = Auto
      comm: f.comm != null ? f.comm : "", commMode: f.commMode === "pct" ? "pct" : "lot", spread: f.spread != null ? f.spread : "",
      last: f.last || 0, archived: false, created: Date.now() };
  }
  function hex8() { return ("0000000" + Math.floor(Math.random() * 4294967296).toString(16)).slice(-8); }
  var accts = [], cur = null, recs = [], server = "", loaded = false, loading = false;
  var blank = newAccount("Account 1");
  function acc() { return cur || blank; }
  function api() { return window.pywebview && window.pywebview.api; }
  function disk(name, args, then) {
    var a = api();
    if (!a || !a[name]) return;
    var fail = function () { note("Replay account: saving to disk failed", "err"); };
    a[name].apply(a, args).then(function (r) { if (r === false || r === null) fail(); else if (then) then(r); }, fail);
  }
  function saveAcct(a, now_) {
    if (!a || !loaded) return;
    clearTimeout(a._t);
    var send = function () { var d = Object.assign({}, a); delete d._t; disk("replay_save", [server, d]); };
    if (now_) send(); else a._t = setTimeout(send, 300);
  }
  function load() {
    var a = api();
    if (loaded || loading || !a || !a.replay_load) return;
    loading = true;
    a.replay_load().then(function (d) {
      loading = false;
      if (!d) { note("Replay accounts could not be loaded", "err"); return; }
      server = d.server; accts = d.accounts; recs = d.trades || []; loaded = true;
      cur = find(d.selected);
      accountChanged();
    }, function () { loading = false; });
  }
  function find(id) { for (var i = 0; i < accts.length; i++) if (accts[i].id === id) return accts[i]; return null; }

  // ---- state ---------------------------------------------------------------
  var live = null;            // latest live MT5 specs (base)
  var ready = false;          // a replay date is applied
  var bid = NaN, now = 0;     // replay BID + playhead (broker time)
  var balance = 0, seq = 0;
  var sid = Date.now().toString(36), sidN = 0;   // v181: one stamp per Replay session - tickets restart at 1 each session, so the Journal needs it to tell sessions apart
  var positions = [], orders = [];
  var pushTimer = 0;

  function sym() { return String(App.symbol || (live && live.symbol) || ""); }
  function base() {
    var b = live && live.ok && live.symbol === sym() ? live : (cfg().base[sym()] || null);
    if (b) return b;
    var d = App.priceDigits === null ? digitsOf(bid) : App.priceDigits, ts = Math.pow(10, -d);
    return { digits: d, point: ts, tick_size: ts, tick_value_loss: ts * 100000, vol_min: 0.01, vol_max: 100, vol_step: 0.01, contract_size: 100000, currency: "USD", spread: 0, leverage: 0 };
  }
  function digitsOf(v) { var s = String(v); return s.indexOf(".") < 0 ? 2 : Math.min(8, s.split(".")[1].length); }
  function tsz() { return Number(base().tick_size) || 0.00001; }
  // v269: a position keeps its own symbol's tick data (correct result on symbol change)
  function ptsz(p) { return p.tsz || tsz(); }
  function ptv(p) { return p.tv || tv(); }
  function tv() { return Number(base().tick_value_loss) || 1; }
  function dg() { return Number(base().digits) || 5; }
  function rnd(p) { var t = tsz(); return Number((Math.round(p / t) * t).toFixed(dg())); }
  function stepD(s) { var x = String(s); return x.indexOf(".") < 0 ? 0 : x.split(".")[1].length; }

  function spread() {
    var c = acc(), b = base(), pt = Number(b.point) || tsz();
    var v = parseFloat(c.spread);
    if (isFinite(v) && v >= 0) return v * pt;
    return Number(b.spread) > 0 ? Number(b.spread) : 0;
  }
  function leverage() {
    var v = parseFloat(acc().lev);
    if (isFinite(v) && v > 0) return v;
    return Number(base().leverage) > 0 ? Number(base().leverage) : 50;
  }
  // v120: commission unit ($/lot or % of position value) is selectable; Auto
  // (empty value) follows what the history / live setting used.
  function autoCommMode() {
    var u = ((T().settings().comm) || {})[sym()];
    if (u && u.v !== "" && u.v != null) return u.mode === "pct" ? "pct" : "lot";
    var m = base().comm_model;
    return m && m.n && m.mode === "pct" ? "pct" : "lot";
  }
  function commMode() {
    var c = acc();
    return c.comm === "" ? autoCommMode() : (c.commMode === "pct" ? "pct" : "lot");
  }
  function commPerLot(price) {
    var c = parseFloat(acc().comm), b = base(), cs = Number(b.contract_size) || 0; price = Number(price) || bid || 0;
    if (isFinite(c) && c >= 0) return acc().commMode === "pct" ? c / 100 * cs * price : c;
    // Auto: the live Commission setting of this symbol, else learned from real deals
    var u = ((T().settings().comm) || {})[sym()];
    if (u && u.v !== "" && u.v != null) return u.mode === "pct" ? Number(u.v) / 100 * cs * price : Number(u.v);
    var m = b.comm_model;
    if (!m || !m.n) return 0;
    return m.mode === "pct" ? (m.in_pct + m.out_pct) * cs * price : (m.in_lot + m.out_lot);
  }
  function askP() { return bid + spread(); }
  function dir(p) { return p.type % 2 === 0 ? 1 : -1; }
  function exitPx(p) { return dir(p) > 0 ? bid : askP(); }
  function plOf(p, px, vol) { return dir(p) * (px - p.price_open) / ptsz(p) * ptv(p) * vol; }
  function marginOf(vol, px) { return vol * px * tv() / tsz() / leverage(); }

  // ---- account numbers ------------------------------------------------------
  function equity() { var e = balance; positions.forEach(function (p) { e += plOf(p, exitPx(p), p.volume); }); return e; }
  function marginUsed() { var m = 0; positions.forEach(function (p) { m += marginOf(p.volume, p.price_open); }); return m; }
  function openRisk() {
    var t = 0, ub = [];
    positions.forEach(function (p) { if (!p.sl) ub.push(p.ticket); else t += Math.max(0, -plOf(p, p.sl, p.volume)); });
    orders.forEach(function (o) { if (!o.sl) ub.push(o.ticket); else t += Math.abs(o.price_open - o.sl) / tsz() * tv() * o.volume; });
    return { v: Math.round(t * 100) / 100, ub: ub };
  }
  function dayStart(t) { return t - (t % DAY); }
  function dayLoss() {   // v269: in Replay = Session DrawDown (this run only, no day boundary)
    var n = 0;
    recs.forEach(function (r) { if (r.sid === sid) n += r.profit + r.costs; });
    return Math.max(0, -Math.round(n * 100) / 100);
  }
  function specs() {
    var b = base(), r = openRisk(), eq = equity();
    return Object.assign({}, b, {
      ok: true, replay: true, symbol: sym(), balance: balance, equity: eq,
      currency: b.currency || "USD", open_risk: r.v, unbounded: r.ub, day_loss: dayLoss(),
      margin_free: eq - marginUsed(), margin_1lot: isFinite(bid) ? marginOf(1, askP()) : 0,
      stops_level: 0, connected: true, trade_allowed: true,
    });
  }

  // ---- feeds to the panel / chart lines (throttled) -------------------------
  function beOf(p) {
    var fee = p.cpl * p.volume, cost = fee - p.realized, ppt = tv() * p.volume;
    if ((p.realized === 0 && cost <= 1e-6) || !(ppt > 0)) return p.price_open;
    return rnd(p.price_open + dir(p) * Math.ceil(cost / ppt - 1e-9) * tsz());
  }
  function list() {
    var d = dg(), out = [];
    orders.slice().sort(function (a, b) { return b.ticket - a.ticket; }).forEach(function (o) {
      out.push({ kind: "pending", ticket: o.ticket, symbol: o.symbol, type: o.type, volume: o.volume, price_open: o.price_open, sl: o.sl, tp: o.tp, r0: o.sl ? Math.abs(o.price_open - o.sl) : 0, digits: d });
    });
    positions.slice().sort(function (a, b) { return b.ticket - a.ticket; }).forEach(function (p) {
      var px = exitPx(p);
      out.push({ ticket: p.ticket, symbol: p.symbol, type: p.type, volume: p.volume, price_open: p.price_open, sl: p.sl, tp: p.tp,
        profit: Math.round(plOf(p, px, p.volume) * 100) / 100, swap: 0, price: px, fee: Math.round(p.cpl * p.volume * 100) / 100,
        be: beOf(p), realized: Math.round(p.realized * 100) / 100, r0: p.r0, digits: d });
    });
    return out;
  }
  // v120: replay ASK line (same style as live) follows BID + spread.
  function askLine() { if (App.ChartCore && App.ChartCore.scheduleAsk) App.ChartCore.scheduleAsk(); }
  function pushNow() {
    pushTimer = 0;
    if (!App.replayActive || !T()) return;
    askLine();
    T().feed.specs(specs());
    T().feed.positions(list());
    acctUI();
    headSub();
    if (App.TradeLines && App.TradeLines.onPrice) App.TradeLines.onPrice();
  }
  function push(now_) { if (now_) { clearTimeout(pushTimer); pushNow(); } else if (!pushTimer) pushTimer = setTimeout(pushNow, 200); }
  function money(v) { return (v < 0 ? "-$" : "$") + Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function acctUI() {
    var b = $("tp-rp-bal"), e = $("tp-rp-eq");
    if (b) b.textContent = money(balance);
    if (e) { var q = equity(); e.textContent = money(q); e.className = "num " + (q > balance + 0.005 ? "tp-pos" : q < balance - 0.005 ? "tp-neg" : ""); }
  }
  function note(msg, kind) { if (T()) T().toast(msg, kind || "info"); }

  // ---- order lifecycle ------------------------------------------------------
  function riskMoney(cmd) { var v = Math.max(0, Number(cmd.risk) || 0); return cmd.risk_mode === "money" ? v : balance * v / 100; }
  function sizeLots(entry, sl, cmd) {
    var b = base(), per = Math.abs(entry - sl) / tsz() * tv() + commPerLot(entry), rm = riskMoney(cmd), step = Number(b.vol_step) || 0.01;
    if (!(rm > 0)) return { err: "Risk must be greater than 0" };
    var lots = Math.min(Math.floor(rm / per / step + 1e-9) * step, Number(b.vol_max) || 100);
    lots = Number(lots.toFixed(stepD(step)));
    if (lots < (Number(b.vol_min) || 0.01) - 1e-9) return { err: "Risk too small: min lot " + b.vol_min + " would risk " + ((Number(b.vol_min) || 0.01) * per).toFixed(2) };
    return { lots: lots, risk: lots * per };
  }
  function maxRiskErr(cmd, add) {
    var mv = Number(cmd.max_risk) || 0;
    if (!(mv > 0)) return null;
    var lim = cmd.max_risk_mode === "money" ? mv : balance * mv / 100, r = openRisk();
    if (r.ub.length) return "Max risk: #" + r.ub[0] + " has no stop loss";
    var dl = cmd.max_risk_basis === "day" ? dayLoss() : 0;
    if (r.v + dl + add > lim + 1e-6) return "Limit reached: open " + r.v.toFixed(2) + " + session loss " + dl.toFixed(2) + " + new " + add.toFixed(2) + " > limit " + lim.toFixed(2);
    return null;
  }
  function marginErr(lots, px) {
    var need = marginOf(lots, px), free = equity() - marginUsed();
    return need > free ? "Not enough free margin: " + lots + " lot needs " + need.toFixed(2) + ", free " + free.toFixed(2) : null;
  }
  function fmtL(v) { return v.toFixed(stepD(base().vol_step || 0.01)); }
  function addPosition(type, lots, entry, sl, tp) {
    var cpl = commPerLot(entry);
    var p = { ticket: ++seq, symbol: sym(), type: type, volume: lots, price_open: entry, sl: sl, tp: tp, time_open: now,
      cpl: cpl, realized: 0, r0: sl ? Math.abs(entry - sl) : 0, sl0: sl, outProfit: 0, outCosts: 0,
      tsz: tsz(), tv: tv(), digits: dg(), spr: spread() };
    balance -= cpl * lots / 2;                     // entry half of the round trip
    positions.push(p);
    return p;
  }
  function closePart(p, px, vol, why) {
    var pr = plOf(p, px, vol), cost = p.cpl * vol;   // entry half (already paid) + exit half
    balance += pr - cost / 2;
    p.volume = Number((p.volume - vol).toFixed(8));
    p.outProfit += pr; p.outCosts -= cost; p.realized += pr - cost;
    var full = p.volume <= 1e-9;
    if (full) positions.splice(positions.indexOf(p), 1);
    // v269: every closed volume is recorded (and written to disk) at once
    record({ sid: sid, ticket: p.ticket, symbol: p.symbol, type: p.type, volume: Number(vol.toFixed(8)), price_open: p.price_open,
      price_close: Number(px.toFixed(p.digits)), profit: Number(pr.toFixed(6)), costs: Number((-cost).toFixed(6)),
      time_open: p.time_open, time_close: now, digits: p.digits, sl0: p.sl0 });
    if (full && why) note(why + " #" + p.ticket + " " + money(Math.round((p.outProfit + p.outCosts) * 100) / 100), p.outProfit + p.outCosts >= 0 ? "ok" : "err");
  }
  function record(r) {
    recs.push(r); ver++;
    var bi = $("tp-rp-balance"); if (bi) bi.disabled = true;   // start balance is fixed from the first result on
    if (loaded) disk("replay_add_trade", [server, cur.id, r]);
    refreshIfChanged();
  }

  function openMarket(cmd) {
    var sl = rnd(Number(cmd.sl) || 0), a = askP(), type, entry;
    if (!(sl > 0)) return err("Invalid stop loss");
    if (sl < bid) { type = 0; entry = a; } else if (sl > a) { type = 1; entry = bid; } else return err("Stop loss is inside the spread");
    var z = sizeLots(entry, sl, cmd); if (z.err) return err(z.err);
    var m = maxRiskErr(cmd, z.risk) || marginErr(z.lots, entry); if (m) return err(m);
    var rr = Math.max(0, Number(cmd.tp_rr) || 0), tp = rr > 0 ? rnd(entry + (entry - sl) * rr) : 0;
    addPosition(type, z.lots, entry, sl, tp);
    push(true);
    return { ok: true, msg: (type ? "SELL " : "BUY ") + fmtL(z.lots) + " lot @ " + entry.toFixed(dg()), lots: z.lots, risk: Math.round(z.risk * 100) / 100 };
  }
  function pendType(isBuy, entry) { return isBuy ? (entry < askP() ? 2 : 4) : (entry > bid ? 3 : 5); }
  function pendingErr(type, entry, sl, tp) {
    var isBuy = type % 2 === 0;
    if (isBuy ? sl >= entry : sl <= entry) return "SL on the wrong side of entry";
    if (tp && (isBuy ? tp <= entry : tp >= entry)) return "TP on the wrong side of entry";
    return null;
  }
  function openPending(cmd) {
    var entry = rnd(Number(cmd.entry) || 0), sl = rnd(Number(cmd.sl) || 0);
    if (!(entry > 0) || !(sl > 0) || entry === sl) return err("Invalid entry / stop loss");
    var isBuy = sl < entry, type = pendType(isBuy, entry), rr = Math.max(0, Number(cmd.tp_rr) || 0);
    var tp = rr > 0 ? rnd(entry + (entry - sl) * rr) : 0, bad = pendingErr(type, entry, sl, tp); if (bad) return err(bad);
    var z = sizeLots(entry, sl, cmd); if (z.err) return err(z.err);
    var m = maxRiskErr(cmd, z.risk); if (m) return err(m);
    orders.push({ ticket: ++seq, symbol: sym(), type: type, volume: z.lots, price_open: entry, sl: sl, tp: tp });
    push(true);
    return { ok: true, msg: PT[type] + " " + fmtL(z.lots) + " lot @ " + entry.toFixed(dg()), lots: z.lots, risk: Math.round(z.risk * 100) / 100 };
  }
  function findPos(t) { t = Number(t); for (var i = 0; i < positions.length; i++) if (positions[i].ticket === t) return positions[i]; return null; }
  function findOrd(t) { t = Number(t); for (var i = 0; i < orders.length; i++) if (orders[i].ticket === t) return orders[i]; return null; }
  function modify(cmd) {
    if (cmd.pending) {
      var o = findOrd(cmd.ticket); if (!o) return err("Order no longer pending");
      var en = cmd.price == null ? o.price_open : rnd(+cmd.price), sl = cmd.sl == null ? o.sl : rnd(+cmd.sl), tp = cmd.tp == null ? o.tp : rnd(+cmd.tp);
      var type = pendType(o.type % 2 === 0, en), bad = pendingErr(type, en, sl, tp); if (bad) return err(bad);
      var lots = o.volume;
      if (cmd.resize) { var z = sizeLots(en, sl, cmd); if (z.err) return err("Risk too small for this SL"); lots = z.lots; }
      o.type = type; o.price_open = en; o.sl = sl; o.tp = tp; o.volume = lots;
      push(true);
      return { ok: true, msg: PT[type] + " " + fmtL(lots) + " lot @ " + en.toFixed(dg()) };
    }
    var p = findPos(cmd.ticket); if (!p) return err("Position is closed");
    var s2 = cmd.sl == null ? p.sl : rnd(+cmd.sl), t2 = cmd.tp == null ? p.tp : rnd(+cmd.tp), cur = exitPx(p), up = dir(p) > 0;
    if (s2 && (up ? s2 >= cur : s2 <= cur)) return err("SL on wrong side of price");
    if (t2 && (up ? t2 <= cur : t2 >= cur)) return err("TP on wrong side of price");
    if (s2 === p.sl && t2 === p.tp) return { ok: true, msg: "No change" };
    p.sl = s2; p.tp = t2; push(true);
    return { ok: true, msg: "#" + p.ticket + " SL " + s2.toFixed(dg()) + " / TP " + t2.toFixed(dg()) };
  }
  function close(cmd) {
    var f = Math.min(1, Math.max(0, Number(cmd.fraction) || 1)), b = base(), step = Number(b.vol_step) || 0.01, vmin = Number(b.vol_min) || 0.01, bad = [];
    (cmd.tickets || []).forEach(function (t) {
      var p = findPos(t); if (!p) return;
      var v = p.volume;
      if (f < 1) {
        v = Number((Math.floor(p.volume * f / step + 1e-9) * step).toFixed(stepD(step)));
        if (v < vmin - 1e-9) { bad.push("#" + p.ticket + " too small for partial close"); return; }
        if (p.volume - v < vmin - 1e-9) v = p.volume;
      }
      closePart(p, exitPx(p), v, "");
    });
    push(true);
    return bad.length ? err(bad.join("; ")) : { ok: true, msg: f >= 1 ? "Closed" : "Partially closed " + Math.round(f * 100) + "%" };
  }
  function riskFree(cmd) {
    var bad = [];
    (cmd.tickets || []).forEach(function (t) {
      var p = findPos(t); if (!p) return;
      var r = modify({ ticket: p.ticket, sl: beOf(p) });
      if (!r.ok) bad.push("#" + p.ticket + ": " + r.msg);
    });
    return bad.length ? err(bad.join("; ")) : { ok: true, msg: "Risk-free set" };
  }
  function cancel(cmd) {
    var n = 0;
    (cmd.tickets || []).forEach(function (t) { var o = findOrd(t); if (o) { orders.splice(orders.indexOf(o), 1); n++; } });
    push(true);
    return { ok: true, msg: "Cancelled " + n + " order" + (n === 1 ? "" : "s") };
  }
  function err(m) { return { ok: false, msg: m }; }

  function handle(kind, cmd) {
    if (!ready || !isFinite(bid)) return err("Select a replay date first");
    if (!loaded && api() && api().replay_load) { load(); return err("Replay account is still loading"); }   // v269
    if (acc().archived && (kind === "trade_open" || kind === "trade_pending")) return err("This account is archived");
    try {
      if (kind === "trade_open") return openMarket(cmd);
      if (kind === "trade_pending") return openPending(cmd);
      if (kind === "trade_modify") return modify(cmd);
      if (kind === "trade_close") return close(cmd);
      if (kind === "trade_riskfree") return riskFree(cmd);
      if (kind === "trade_cancel") return cancel(cmd);
    } catch (e) { return err("Replay trade error: " + e); }
    return err("Unknown trade command");
  }

  // ---- price engine: walk each 1s candle O -> L/H -> C ----------------------
  // BID path; ASK-side levels are compared as level - spread. A level already
  // passed at the segment start (gap) fills at that start price.
  function hit(a, b, lvl, up) {
    if (up) { if (a >= lvl) return a; if (b >= lvl) return lvl; }
    else { if (a <= lvl) return a; if (b <= lvl) return lvl; }
    return null;
  }
  function segment(a, b) {
    var S = spread(), i, x;
    for (i = orders.length - 1; i >= 0; i--) {
      var o = orders[i], askSide = o.type === 2 || o.type === 4, up = o.type === 4 || o.type === 3;
      x = hit(a, b, askSide ? o.price_open - S : o.price_open, up);
      if (x === null) continue;
      var fill = rnd(askSide ? x + S : x);
      if (marginErr(o.volume, fill)) { orders.splice(i, 1); note("#" + o.ticket + " cancelled: not enough margin", "err"); continue; }
      orders.splice(i, 1);
      var p = addPosition(o.type % 2 === 0 ? 0 : 1, o.volume, fill, o.sl, o.tp);
      p.ticket = o.ticket; p.fresh = true; seq = Math.max(seq, o.ticket);
      note(PT[o.type] + " filled #" + o.ticket + " @ " + fill.toFixed(dg()));
    }
    for (i = positions.length - 1; i >= 0; i--) {
      var q = positions[i], buy = q.type === 0, off = buy ? 0 : S, s = null, t = null;
      if (q.fresh) { q.fresh = false; continue; }   // filled inside this segment: checked from the next one
      if (q.sl) s = hit(a, b, q.sl - off, !buy);
      if (q.tp) t = hit(a, b, q.tp - off, buy);
      if (s === null && t === null) continue;
      var isSL = s !== null && (t === null || Math.abs(s - a) <= Math.abs(t - a));
      var px = (isSL ? s : t) + off;
      closePart(q, rnd(px), q.volume, isSL ? "SL hit" : "TP hit");
    }
  }
  function stopOut() {
    if (!positions.length) return;
    var m = marginUsed(), e = equity();
    if (e <= 0 || (m > 0 && e / m < 0.5)) {
      positions.slice().forEach(function (p) { closePart(p, exitPx(p), p.volume, ""); });
      note("Stop out: margin level below 50%, all trades closed", "err");
    }
  }
  function onCandle(c) {
    if (!App.replayActive || !c) return;
    var o = +c.open, h = +c.high, l = +c.low, cl = +c.close;
    now = Number(c.time) || now;
    if (orders.length || positions.length) {
      var path = cl >= o ? [o, l, h, cl] : [o, h, l, cl];
      if (isFinite(bid) && bid !== o) segment(o, o);       // gap from the previous close
      for (var i = 0; i < 3 && (orders.length || positions.length); i++) segment(path[i], path[i + 1]);
      bid = cl;
      stopOut();
      push(false);
    } else bid = cl;
    // v269: History changes only when a later result is reached or a period boundary passes
    if (now >= nextAt || (dayStart(now) !== seenDay && periodCut(view.period) !== seenCut)) refreshIfChanged();
    seenDay = dayStart(now);
    askLine();
  }

  // ---- v269: history (market time, relative to the replay playhead) --------
  var view = { period: "session", except: false };
  var ver = 0, nextAt = Infinity, seenDay = 0, seenCut = 0, shown = "", closedMemo = null, closedKey = "";
  function periodCut(period) {
    var ds = dayStart(now), d = new Date(now * 1000);
    if (period === "week") return ds - ((d.getUTCDay() + 1) % 7) * DAY;   // since Saturday
    if (period === "month") return ds - (d.getUTCDate() - 1) * DAY;
    if (period === "3month") return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 2, 1) / 1000;
    return 0;
  }
  // one row per trade; partial closes reached by the playhead are summed. No future results.
  function rows(cut, keep, src, until) {
    var by = {}, out = [], end = until === undefined ? now : until;
    (src || recs).forEach(function (r) {
      if (r.time_close > end || r.time_close < cut || !keep(r)) return;
      var k = r.sid + "_" + r.ticket, t = by[k];
      if (!t) {
        t = by[k] = Object.assign({ position_id: r.ticket }, r, { pv: r.price_close * r.volume });
        out.push(t); return;
      }
      t.volume += r.volume; t.pv += r.price_close * r.volume; t.profit += r.profit; t.costs += r.costs;
      t.time_close = Math.max(t.time_close, r.time_close);
    });
    out.forEach(function (t) {
      t.volume = Number(t.volume.toFixed(8)); t.price_close = Number((t.pv / t.volume).toFixed(t.digits)); delete t.pv;
      t.profit = Math.round(t.profit * 100) / 100; t.costs = Math.round(t.costs * 100) / 100;
    });
    return out;
  }
  // History outside Replay: days = -1 all, 0 last session.
  // The session stamp (sid) starts with the real clock time (used to order the P/L curve).
  function ranAt(r) { return parseInt(String(r.sid).slice(0, 8), 36) || 0; }
  function savedHistory(list, days) {
    var last = list.length ? list[list.length - 1].sid : "";
    var out = rows(0, function (r) { return days < 0 || r.sid === last; }, list, Infinity);
    var order = out.slice().sort(function (a, b) { return ranAt(b) - ranAt(a) || b.time_close - a.time_close; });
    return { trades: out, order: order, broker_now: Date.now() / 1000 };   // real "today" for the day labels
  }
  function select() {
    if (!ready) return [];
    var s = view.period === "session", ex = !s && view.except;
    return rows(periodCut(view.period), function (r) { return s ? r.sid === sid : !(ex && r.sid === sid); });
  }
  function sign(list) { return list.map(function (t) { return t.sid + t.ticket + ":" + t.time_close + ":" + t.volume; }).join(); }
  function mark(list) {   // remember what is on screen and when it can next change
    shown = sign(list); seenDay = dayStart(now); seenCut = periodCut(view.period); nextAt = Infinity;
    recs.forEach(function (r) { if (r.time_close > now && r.time_close < nextAt) nextAt = r.time_close; });
  }
  function refreshIfChanged() {
    ver++;
    var list = select(), changed = sign(list) !== shown;
    mark(list);
    if (changed && T()) T().refreshHistory();
  }
  function history(period, except) {
    view.period = period; view.except = !!except;
    var list = select();
    mark(list);
    return { trades: list, broker_now: now, error: ready ? "" : "Select a replay date first" };
  }
  // current session only (Journal entry points); partly closed trades still open are listed by open()
  function closed() {
    var key = ver + "/" + positions.length;
    if (key !== closedKey) {
      var open = {}; positions.forEach(function (p) { open[p.ticket] = 1; });
      closedKey = key; closedMemo = rows(0, function (r) { return r.sid === sid && !open[r.ticket]; });
    }
    return closedMemo;
  }

  // ---- session / mode -------------------------------------------------------
  // v269: balance = start + recorded results - entry commission of still-open volume
  function recalc() {
    var b = Math.max(0, Number(acc().balance) || 0);
    recs.forEach(function (r) { b += r.profit + r.costs; });
    positions.forEach(function (p) { b -= p.cpl * p.volume / 2; });
    balance = b;
  }
  function discardOpen() { positions = []; orders = []; }
  function newSession() {
    discardOpen(); seq = 0; now = 0; ver++;
    sid = Date.now().toString(36) + (++sidN);
    recalc();
  }
  function accountChanged() {
    recalc(); ver++; accountsUI();
    if (!App.replayActive) return;
    fillUI(); push(true); refreshIfChanged();
  }
  function busy() {
    if (!loaded) { note("Replay account is still loading", "err"); return true; }
    if (positions.length || orders.length) { note("Close all positions and pending orders first", "err"); return true; }
    return false;
  }
  function choose(a) {
    if (cur && loaded) { var s = stats(recs); cur.net = s.net; }   // keeps its list balance right
    cur = a; recs = [];
    var id = a.id;
    loaded = false;   // no trading / saving until this account's history is in
    disk("replay_select", [server, id], function (list) {
      if (cur.id !== id) return;
      recs = list; loaded = true; accountChanged();
    });
    accountChanged();
  }
  function addAccount(name, from) {
    var a = newAccount(name, from);
    accts.push(a); saveAcct(a, true);
    return a;
  }
  function nextName() {
    var n = 0;
    accts.forEach(function (a) { var m = /^Account (\d+)$/.exec(a.name); if (m) n = Math.max(n, +m[1]); });
    return "Account " + (n + 1);
  }
  function fallback() {   // after archive / delete: another active account, else a new one
    var a = accts.filter(function (x) { return !x.archived; })[0] || addAccount(nextName(), cur);
    choose(a);
  }

  // ---- v269: account header (selector list, actions menu, inline ask) ------
  var popEl = null, showArch = false, asking = null, subTxt = "";
  function stats(list) {   // net result + trade count of an account's records
    var seen = {}, net = 0, n = 0;
    list.forEach(function (r) { var k = r.sid + "_" + r.ticket; net += r.profit + r.costs; if (!seen[k]) { seen[k] = 1; n++; } });
    return { net: net, count: n };
  }
  function headSub() {
    var el = $("tp-rp-accsub"); if (!el) return;
    var n = stats(recs).count, t = money(balance) + " \u00b7 " + n + " trade" + (n === 1 ? "" : "s");
    if (t !== subTxt) el.textContent = subTxt = t;
  }
  function accountsUI() {
    var name = $("tp-rp-accname"); if (!name) return;
    var arch = !!acc().archived, inner = $("tp-rp-inner");
    name.textContent = acc().name;
    $("tp-rp-acctag").hidden = !arch;
    $("tp-rp-body").classList.toggle("locked", arch);   // archived: settings blurred, not usable
    inner.inert = arch;
    $("tp-rp-arch").textContent = arch ? "Restore" : "Archive";
    $("tp-rp-resetact").hidden = arch;
    headSub(); closePop(); ask(null);
  }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }
  function accItem(a) {
    var b = el("button", "tp-acc-item" + (a === cur ? " on" : ""));
    b.type = "button"; b.setAttribute("data-id", a.id);
    var sum = a === cur ? balance : (Number(a.balance) || 0) + (Number(a.net) || 0);
    b.appendChild(el("span", "n", a.name)); b.appendChild(el("span", "v num", money(sum)));
    return b;
  }
  function renderList() {
    var box = $("tp-rp-list"), byAge = accts.slice().sort(function (a, b) { return a.created - b.created; });
    var old = byAge.filter(function (a) { return a.archived; });
    box.textContent = "";
    byAge.forEach(function (a) { if (!a.archived) box.appendChild(accItem(a)); });
    if (old.length) {
      var h = el("button", "tp-acc-group" + (showArch ? " open" : ""), "Archived (" + old.length + ")");
      h.type = "button"; h.setAttribute("data-act", "group");
      box.appendChild(el("div", "tp-acc-line")); box.appendChild(h);
      if (showArch) old.forEach(function (a) { box.appendChild(accItem(a)); });
    }
    var add = el("button", "tp-acc-new", "+  New account");
    add.type = "button"; add.setAttribute("data-act", "new");
    box.appendChild(el("div", "tp-acc-line")); box.appendChild(add);
  }
  function outside(e) { if (!$("tp-rp-accbox").contains(e.target)) closePop(); }
  function escPop(e) { if (e.key === "Escape") { e.stopPropagation(); closePop(); } }
  function closePop() {
    if (!popEl) return;
    popEl.hidden = true; popEl = null;
    $("tp-rp-acc").setAttribute("aria-expanded", "false"); $("tp-rp-more").setAttribute("aria-expanded", "false");
    document.removeEventListener("mousedown", outside, true); document.removeEventListener("keydown", escPop, true);
  }
  function openPop(id, btn) {
    var box = $(id), same = popEl === box;
    closePop(); ask(null);
    if (same) return;
    if (id === "tp-rp-list") { showArch = !!acc().archived; renderList(); }
    box.hidden = false; popEl = box; $(btn).setAttribute("aria-expanded", "true");
    document.addEventListener("mousedown", outside, true); document.addEventListener("keydown", escPop, true);
  }
  function ask(mode) {   // inline name box / delete confirmation
    var box = $("tp-rp-ask"), inp = $("tp-rp-name"), txt = $("tp-rp-asktext");
    if (!box) return;
    asking = mode; box.hidden = !mode;
    if (!mode) return;
    inp.hidden = mode === "delete";
    box.classList.toggle("danger", mode === "delete");
    txt.textContent = mode === "delete" ? "Delete \u201c" + cur.name + "\u201d and its history?" : "";
    $("tp-rp-ok").textContent = mode === "delete" ? "Delete" : "Save";
    if (mode !== "delete") { inp.value = mode === "new" ? nextName() : cur.name; inp.focus(); inp.select(); }
  }
  function confirmAsk() {
    var mode = asking, name = $("tp-rp-name").value.trim().slice(0, 40);
    if (!mode || (mode !== "delete" && !name)) return;
    if (mode === "rename") { cur.name = name; saveAcct(cur, true); accountsUI(); return; }
    if (busy()) return;
    if (mode === "new") { choose(addAccount(name, cur.archived ? null : cur)); return; }
    var gone = cur;
    clearTimeout(gone._t);
    disk("replay_delete", [server, gone.id]);
    accts.splice(accts.indexOf(gone), 1);
    fallback();
  }
  function toggleArchive() {
    if (busy()) return;
    cur.archived = !cur.archived; saveAcct(cur, true);
    if (cur.archived) fallback(); else accountChanged();
  }
  function resetAccount() {   // nothing is deleted: archive this account, continue on a copy of its settings
    if (!loaded) return;
    var old = cur;
    discardOpen();
    var a = addAccount(nextName(), old);
    old.archived = true; saveAcct(old, true);
    choose(a); push(true);
    note("\u201c" + old.name + "\u201d archived, new account " + money(balance));
  }
  function bindAccounts() {
    if (!$("tp-rp-accbox")) return;
    $("tp-rp-acc").addEventListener("click", function () { openPop("tp-rp-list", "tp-rp-acc"); });
    $("tp-rp-more").addEventListener("click", function () { if (loaded) openPop("tp-rp-menu", "tp-rp-more"); });
    $("tp-rp-list").addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      var act = b.getAttribute("data-act");
      if (act === "group") { showArch = !showArch; renderList(); return; }
      var a = find(b.getAttribute("data-id"));
      closePop();
      if (act === "new") { if (!busy()) ask("new"); }
      else if (a && a !== cur && !busy()) choose(a);
    });
    $("tp-rp-menu").addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      var act = b.getAttribute("data-act");
      closePop();
      if (act === "rename") ask("rename");
      else if (act === "archive") toggleArchive();
      else if (act === "reset") resetAccount();
      else if (act === "delete" && !busy()) ask("delete");
    });
    $("tp-rp-ok").addEventListener("click", confirmAsk);
    $("tp-rp-no").addEventListener("click", function () { ask(null); });
    $("tp-rp-name").addEventListener("keydown", function (e) {
      e.stopPropagation();
      if (e.key === "Enter") confirmAsk(); else if (e.key === "Escape") ask(null);
    });
  }
  bindAccounts();

  // v120: in Replay the Risk and Take-profit-lock rows live inside the account box.
  function placeRows(on) {
    var slot = $("tp-rp-slot"), risk = $("tp-row-risk"), tp = $("tp-row-tp"), comm = $("tp-live-comm"), calc = $("tp-calc-box");
    if (!slot || !risk || !tp || !comm || !calc) return;
    if (on && risk.parentNode !== slot) { slot.appendChild(risk); slot.appendChild(tp); }
    else if (!on && risk.parentNode === slot) { comm.parentNode.insertBefore(risk, comm); calc.parentNode.insertBefore(tp, calc); /* v121: TP lock above Calculated lot */ }
  }
  function setMode(on) {
    placeRows(on);
    if (T()) T().ddLabels(on);   // v269
    panel.classList.toggle("tp-replay", on);
    var tab = panel.querySelector('.tp-tab[data-tab="trade"]');
    if (tab) tab.textContent = on ? "Replay Trade" : "Trade";
  }
  function fillUI() {
    var c = acc();
    var set = function (id, v) { var el = $(id); if (el && document.activeElement !== el) el.value = v === "" || v == null ? "" : String(v); };
    var bi = $("tp-rp-balance");
    if (bi) bi.disabled = recs.length > 0;   // v269: fixed once a trade is recorded
    set("tp-rp-balance", c.balance); set("tp-rp-lev", c.lev); set("tp-rp-comm", c.comm); set("tp-rp-spread", c.spread);
    commUnitUI();
    acctUI();
  }
  function commUnitUI() {
    var g = $("tp-rp-comm-unit"); if (!g) return;
    var m = commMode(), auto = acc().comm === "";
    g.classList.toggle("tp-auto", auto);
    g.querySelectorAll("button").forEach(function (x) { x.classList.toggle("active", x.getAttribute("data-u") === m); });
  }
  function summary() {
    var list = rows(0, function (r) { return r.sid === sid; }), n = 0;
    if (!list.length) return;
    list.forEach(function (t) { n += t.profit + t.costs; });
    note("Replay session ended: " + list.length + " trade" + (list.length === 1 ? "" : "s") + ", net " + money(Math.round(n * 100) / 100), n >= 0 ? "ok" : "err");
  }

  document.addEventListener("App:replayStarted", function (e) {
    var d = e.detail || {}, tf = Number(d.tf) || 1;
    if (ready && (positions.length || orders.length)) {
      positions.slice().forEach(function (p) { closePart(p, exitPx(p), p.volume, ""); });
      orders = [];
      note("Replay date changed: open trades closed", "info");
    }
    now = Number(d.at) || (Number(d.ts) || 0) + (App.VirtualTf && App.VirtualTf.isRange(tf) ? 0 : tf - 1); // v120: exact second
    var arr = App.candlesByTf && App.candlesByTf[tf];
    bid = isFinite(Number(d.price)) ? Number(d.price) : arr && arr.length ? Number(arr[arr.length - 1].close) : Number(App.livePrice);
    ready = true; saveSpread(); recalc(); ver++;
    setMode(true); fillUI(); push(true);
    mark(select());
    if (T()) T().refreshHistory();
    askLine();
  });
  document.addEventListener("App:replayCandle", function (e) { onCandle(e.detail); });
  document.addEventListener("App:replayExited", function () {
    var end = now; now = Infinity; summary(); now = end;
    ready = false; bid = NaN; newSession();   // v269: open trades are discarded, not recorded
    setMode(false);
    if (T()) T().reset();
  });
  document.addEventListener("App:symbolChanged", function () {
    if (!App.replayActive || !positions.length && !orders.length) return;
    // v269: BID still belongs to the old symbol, so use the spread the position was opened with
    positions.slice().forEach(function (p) { closePart(p, dir(p) > 0 ? bid : bid + p.spr, p.volume, ""); }); orders = [];
    note("Symbol changed: replay trades closed", "info"); push(true);
  });

  // v269: Replay mode entered (waiting for a date) = a new session: switch the panel right away.
  document.addEventListener("App:replayMode", function () {
    load();
    ready = false; bid = NaN; newSession(); setMode(true); fillUI(); accountsUI();
    if (T()) { T().feed.positions([]); T().feed.specs(specs()); T().replayMode(); }
  });
  // the api object can exist before its methods do: always listen too (load() ignores a second call)
  window.addEventListener("pywebviewready", load);
  load();

  // ---- settings inputs ------------------------------------------------------
  function bind(id, key, allowEmpty) {
    var el = $(id); if (!el) return;
    el.addEventListener("keydown", function (e) { e.stopPropagation(); });
    el.addEventListener("input", function () {
      var v = el.value.trim(), c = acc();
      if (allowEmpty && v === "") c[key] = "";
      else { var n = parseFloat(v.replace(",", ".")); if (!isFinite(n) || n < 0) { el.style.color = "var(--down)"; return; } c[key] = n; }
      el.style.color = "";
      if (key === "balance") recalc();
      saveAcct(cur);
      if (App.replayActive) push(true);
    });
  }
  bind("tp-rp-balance", "balance", false);
  bind("tp-rp-lev", "lev", true);
  bind("tp-rp-comm", "comm", true);
  bind("tp-rp-spread", "spread", true);
  var cu = $("tp-rp-comm-unit");
  if (cu) cu.addEventListener("click", function (e) {
    var b = e.target.closest("button"); if (!b) return;
    acc().commMode = b.getAttribute("data-u") === "pct" ? "pct" : "lot";
    commUnitUI(); saveAcct(cur);
    if (App.replayActive) push(true);
  });
  document.getElementById("tp-rp-comm") && $("tp-rp-comm").addEventListener("input", commUnitUI);
  // live specs: keep the newest + a small per-symbol copy (offline replay)
  var lastBaseKey = "";
  function setBase(d) {
    if (!d || !d.ok || d.replay) return;
    live = d;
    if (!d.symbol) return;
    var b = { digits: d.digits, point: d.point, tick_size: d.tick_size, tick_value_loss: d.tick_value_loss, vol_min: d.vol_min, vol_max: d.vol_max,
      vol_step: d.vol_step, contract_size: d.contract_size, currency: d.currency, leverage: d.leverage, comm_model: d.comm_model };
    var k = d.symbol + JSON.stringify(b);
    if (k === lastBaseKey) return;
    lastBaseKey = k;
    b.spread = d.spread;
    cfg().base[d.symbol] = b; T().save();   // spread alone is re-saved only when a replay starts
  }
  function saveSpread() {
    var s0 = sym(), b = cfg().base[s0];
    if (live && live.ok && live.symbol === s0 && b && live.spread > 0 && b.spread !== live.spread) { b.spread = live.spread; T().save(); }
  }

  function hint() {
    var b = base(), pt = Number(b.point) || tsz();
    var auto = function (k) { return acc()[k] === "" ? " (auto)" : ""; };
    return "Replay · min " + b.vol_min + " · step " + b.vol_step + " · commission " + commPerLot().toFixed(2) + "/lot" + (commMode() === "pct" ? " (%)" : "") + auto("comm") +
      " · spread " + Math.round(spread() / pt) + " pts" + auto("spread") + " · 1:" + leverage() + auto("lev");
  }

  // v120: last replay playhead (broker time), saved with the trade settings (disk).
  function saveLast(ts, now) { if (!cur) return; cur.last = Number(ts) || 0; saveAcct(cur, now); } // v126: now = immediate; v269: per account
  function getLast() { var v = Number(acc().last); return isFinite(v) && v > 0 ? v : null; }

  App.ReplayTrade = {
    saveLast: saveLast,
    getLast: getLast,
    ready: function () { return App.replayActive && ready && isFinite(bid); },
    bid: function () { return bid; },
    ask: function () { return askP(); },
    commPerLot: commPerLot,
    handle: handle,
    history: history,
    savedHistory: savedHistory,
    closed: closed,  // v182
    sid: function () { return sid; },
    open: function () { return positions.map(function (p) { return { position_id: p.ticket, symbol: p.symbol, type: p.type, price_open: p.price_open, time_open: p.time_open, sl0: p.sl0 }; }); },   // v138: open trades (entry only) for the Journal
    setBase: setBase,
    refresh: function () { if (App.replayActive) { setMode(true); fillUI(); push(true); } },
    hint: hint,
  };
  newSession();
})();
