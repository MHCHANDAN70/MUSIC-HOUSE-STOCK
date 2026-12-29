/* MUSIC HOUSE Smart Stock Manager - data layer.
   All business rules live here. Every change that touches stock runs in ONE IndexedDB transaction.
   Money is stored as whole paise (integers) so totals never drift. */
'use strict';
const DB = (() => {
  const NAME = 'musichouse-stock', VERSION = 1;
  const STORES = ['companies', 'products', 'sales', 'audit', 'settings'];
  const MAX_QTY = 1000000, MAX_PAISE = 1e11;
  let dbp;

  function open() {
    if (dbp) return dbp;
    dbp = new Promise((resolve, reject) => {
      const r = indexedDB.open(NAME, VERSION);
      r.onupgradeneeded = () => {
        const d = r.result;
        const c = d.createObjectStore('companies', { keyPath: 'id', autoIncrement: true });
        c.createIndex('nameKey', 'nameKey', { unique: true });
        const p = d.createObjectStore('products', { keyPath: 'id', autoIncrement: true });
        p.createIndex('companyModel', ['companyId', 'nameKey'], { unique: true });
        const s = d.createObjectStore('sales', { keyPath: 'id', autoIncrement: true });
        s.createIndex('token', 'token', { unique: true });
        d.createObjectStore('audit', { keyPath: 'id', autoIncrement: true });
        d.createObjectStore('settings', { keyPath: 'key' });
      };
      r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); dbp = null; }; resolve(r.result); };
      r.onerror = () => { dbp = null; reject(r.error); };
    });
    return dbp;
  }

  const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

  async function run(mode, work) {
    const db = await open();
    const tx = db.transaction(STORES, mode);
    const done = new Promise((res, rej) => {
      tx.oncomplete = res;
      tx.onabort = () => rej(tx.error || new Error('Nothing was saved. The phone storage may be full.'));
    });
    done.catch(() => {});
    let out;
    try { out = await work(n => tx.objectStore(n)); }
    catch (e) { try { tx.abort(); } catch (_) {} throw e; }
    await done;
    return out;
  }

  /* ---------- validation ---------- */
  const clean = v => String(v ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim();
  // "Flip 6", "flip-6" and "FLIP6" are the same model.
  const key = v => clean(v).toLowerCase().replace(/[\s\-_]/g, '') || clean(v).toLowerCase();

  function name(v, label) {
    const s = clean(v);
    if (!s) throw new Error(label + ' is required.');
    if (s.length > 80) throw new Error(label + ' is too long (80 characters maximum).');
    return s;
  }
  function qty(v, label, min = 0) {
    const s = String(v ?? '').trim();
    const n = Number(s);
    if (!s || !Number.isInteger(n) || n < min || n > MAX_QTY)
      throw new Error(`${label} must be a whole number of ${min} or more.`);
    return n;
  }
  function money(v, label, required = false) {
    const s = String(v ?? '').replace(/[,₹\s]/g, '');
    if (!s) { if (required) throw new Error(label + ' is required.'); return null; }
    if (!/^\d+(\.\d{1,2})?$/.test(s)) throw new Error(label + ' must be a valid amount, for example 1250 or 1250.50.');
    const p = Math.round(Number(s) * 100);
    if (p > MAX_PAISE) throw new Error(label + ' is too large.');
    if (required && p === 0) throw new Error(label + ' must be more than zero.');
    return p;
  }
  function phone(v) {
    const s = clean(v);
    if (s && !/^\+?[\d\s-]{6,17}$/.test(s)) throw new Error('Phone number looks wrong. Use digits only, or leave it empty.');
    return s;
  }

  const companyByName = (st, n) => req(st('companies').index('nameKey').get(key(n)));
  const productByName = (st, companyId, model) => req(st('products').index('companyModel').get([companyId, key(model)]));

  function log(st, type, p, companyName, before, after, reason, saleId) {
    st('audit').add({ at: Date.now(), type, productId: p?.id ?? null, companyName,
      modelName: p?.name ?? '', before, after, reason: reason || '', saleId: saleId ?? null });
  }

  // When a missing purchase price is filled in, earlier tracked sales of that product get it too.
  async function backfillCost(st, productId, cost) {
    if (cost === null) return;
    for (const s of await req(st('sales').getAll()))
      if (s.productId === productId && s.unitCost === null && s.trackedQty > 0) st('sales').put({ ...s, unitCost: cost });
  }

  /* ---------- companies ---------- */
  const saveCompany = ({ id, name: n, icon }) => run('readwrite', async st => {
    n = name(n, 'Company name');
    const same = await companyByName(st, n);
    if (same && same.id !== id) throw new Error(`"${same.name}" already exists.`);
    if (!id) return req(st('companies').add({ name: n, nameKey: key(n), icon, createdAt: Date.now() }));
    const old = await req(st('companies').get(id));
    if (!old) throw new Error('This company no longer exists.');
    st('companies').put({ ...old, name: n, nameKey: key(n), icon });
    for (const s of await req(st('sales').getAll()))
      if (s.companyId === id) st('sales').put({ ...s, companyName: n });
    return id;
  });

  const deleteCompany = id => run('readwrite', async st => {
    const c = await req(st('companies').get(id));
    if (!c) return;
    for (const p of await req(st('products').getAll()))
      if (p.companyId === id) { log(st, 'Product deleted', p, c.name, p.qty, 0, 'Company deleted'); st('products').delete(p.id); }
    // Sales are money records: they are kept, with the company name written on each one.
    for (const s of await req(st('sales').getAll()))
      if (s.companyId === id) st('sales').put({ ...s, companyId: null, productId: null });
    st('companies').delete(id);
  });

  /* ---------- products ---------- */
  function productInput(d) {
    return { name: name(d.name, 'Product / model name'), qty: qty(d.qty, 'Quantity'),
      purchase: money(d.purchase, 'Purchase price'), selling: money(d.selling, 'Selling price'),
      lowAt: String(d.lowAt ?? '').trim() === '' ? null : qty(d.lowAt, 'Low-stock level') };
  }

  // Returns {duplicate} without saving if the model already exists and merge was not confirmed.
  const addProduct = (companyId, d, merge = false) => run('readwrite', async st => {
    const c = await req(st('companies').get(companyId));
    if (!c) throw new Error('This company no longer exists.');
    const i = productInput(d);
    const old = await productByName(st, companyId, i.name);
    if (old) {
      if (!merge) return { duplicate: old };
      if (old.qty + i.qty > MAX_QTY) throw new Error('Total quantity is too large.');
      const p = { ...old, qty: old.qty + i.qty, purchase: i.purchase ?? old.purchase,
        selling: i.selling ?? old.selling, lowAt: i.lowAt ?? old.lowAt };
      st('products').put(p);
      log(st, 'Stock added', p, c.name, old.qty, p.qty, 'Added to existing model');
      await backfillCost(st, p.id, p.purchase);
      return { id: p.id, merged: true };
    }
    const p = { companyId, ...i, nameKey: key(i.name), createdAt: Date.now() };
    p.id = await req(st('products').add(p));
    log(st, 'Product added', p, c.name, 0, p.qty, 'Opening stock');
    await backfillCost(st, p.id, p.purchase);
    return { id: p.id };
  });

  const updateProduct = (id, d, reason) => run('readwrite', async st => {
    const old = await req(st('products').get(id));
    if (!old) throw new Error('This product no longer exists.');
    const i = productInput(d);
    const c = await req(st('companies').get(old.companyId));
    const same = await productByName(st, old.companyId, i.name);
    if (same && same.id !== id) throw new Error(`"${same.name}" already exists in this company.`);
    reason = clean(reason);
    // d.wasQty is the quantity shown when the form opened; a sale made meanwhile must not be overwritten.
    if (d.wasQty !== undefined && i.qty === Number(d.wasQty)) i.qty = old.qty;
    else if (d.wasQty !== undefined && old.qty !== Number(d.wasQty)) throw new Error('Stock changed while this form was open. Close it and try again.');
    if (i.qty !== old.qty && !reason) throw new Error('Enter a reason for changing the quantity.');
    const p = { ...old, ...i, nameKey: key(i.name) };
    st('products').put(p);
    if (p.qty !== old.qty) log(st, 'Stock adjusted', p, c.name, old.qty, p.qty, reason);
    else log(st, 'Product edited', p, c.name, old.qty, p.qty, old.name !== p.name ? `Renamed from ${old.name}` : '');
    if (p.name !== old.name)
      for (const s of await req(st('sales').getAll()))
        if (s.productId === id) st('sales').put({ ...s, modelName: p.name });
    await backfillCost(st, id, p.purchase);
  });

  const deleteProduct = id => run('readwrite', async st => {
    const p = await req(st('products').get(id));
    if (!p) return;
    const c = await req(st('companies').get(p.companyId));
    log(st, 'Product deleted', p, c?.name, p.qty, 0, 'Deleted by user');
    st('products').delete(id);
  });

  /* ---------- sales ---------- */
  function saleInput(d) {
    const soldAt = new Date(d.soldAt).getTime();
    if (!Number.isFinite(soldAt)) throw new Error('Enter the sale date and time.');
    if (soldAt > Date.now() + 5 * 60000) throw new Error('Sale date cannot be in the future.');
    return { companyName: name(d.company, 'Company'), modelName: name(d.model, 'Product / model'),
      qty: qty(d.qty, 'Quantity sold', 1), price: money(d.price, 'Selling price per unit', true),
      customer: clean(d.customer).slice(0, 80), phone: phone(d.phone), soldAt };
  }

  // Finds (or creates) the company and finds the product, if there is one.
  async function target(st, i) {
    let c = await companyByName(st, i.companyName);
    if (!c) {
      c = { name: i.companyName, nameKey: key(i.companyName), icon: 'store', createdAt: Date.now() };
      c.id = await req(st('companies').add(c));
    }
    const p = await productByName(st, c.id, i.modelName);
    return { c, p };
  }

  // Deducts what is available, never below zero. Returns how many units came out of stock.
  function take(st, p, companyName, wanted, type, saleId) {
    if (!p) return 0;
    const n = Math.min(p.qty, wanted);
    if (n > 0) { log(st, type, p, companyName, p.qty, p.qty - n, '', saleId); p.qty -= n; st('products').put(p); }
    return n;
  }
  async function giveBack(st, productId, n, type, saleId, companyName) {
    if (!n || !productId) return;
    const p = await req(st('products').get(productId));
    if (!p) return; // product was deleted: there is no stock record to return to
    log(st, type, p, companyName, p.qty, p.qty + n, '', saleId);
    p.qty += n; st('products').put(p);
  }

  const addSale = (d, token) => run('readwrite', async st => {
    const dup = await req(st('sales').index('token').get(token));
    if (dup) return dup; // double tap on Save
    const i = saleInput(d);
    const { c, p } = await target(st, i);
    const s = { ...i, token, companyId: c.id, companyName: c.name, modelName: p?.name ?? i.modelName,
      productId: p?.id ?? null, trackedQty: 0, untrackedQty: i.qty, unitCost: null, status: 'active', createdAt: Date.now() };
    s.id = await req(st('sales').add(s));
    s.trackedQty = take(st, p, c.name, i.qty, 'Sale', s.id);
    s.untrackedQty = i.qty - s.trackedQty;
    if (s.trackedQty > 0) s.unitCost = p.purchase;
    st('sales').put(s);
    return s;
  });

  const editSale = (id, d) => run('readwrite', async st => {
    const old = await req(st('sales').get(id));
    if (!old || old.status !== 'active') throw new Error('This sale can no longer be edited.');
    const i = saleInput(d);
    const sameItem = key(i.companyName) === key(old.companyName) && key(i.modelName) === key(old.modelName);
    let s = { ...old, ...i, companyName: old.companyName, modelName: old.modelName, updatedAt: Date.now() };
    if (!sameItem) {
      // Different item: return the old units, then deduct from the new item.
      await giveBack(st, old.productId, old.trackedQty, 'Sale edited (returned)', id, old.companyName);
      const { c, p } = await target(st, i);
      s.companyId = c.id; s.companyName = c.name; s.modelName = p?.name ?? i.modelName; s.productId = p?.id ?? null;
      s.trackedQty = take(st, p, c.name, i.qty, 'Sale edited (deducted)', id);
      s.unitCost = s.trackedQty ? p.purchase : null;
    } else if (i.qty < old.qty) {
      // Same item, fewer units: untracked units are removed first.
      s.trackedQty = Math.min(old.trackedQty, i.qty);
      await giveBack(st, old.productId, old.trackedQty - s.trackedQty, 'Sale edited (returned)', id, old.companyName);
    } else if (i.qty > old.qty) {
      const extra = i.qty - old.qty;
      let p = old.productId ? await req(st('products').get(old.productId)) : null;
      // A sale recorded before the product existed can use it for the extra units only.
      if (!old.productId && old.companyId) p = await productByName(st, old.companyId, old.modelName);
      const n = take(st, p, old.companyName, extra, 'Sale edited (deducted)', id);
      s.trackedQty = old.trackedQty + n;
      if (n) { s.productId = p.id; s.unitCost = old.unitCost ?? p.purchase; }
    }
    // Price, customer or date changes alone never move stock.
    s.untrackedQty = s.qty - s.trackedQty;
    if (sameItem && d.cost !== undefined && s.trackedQty > 0) s.unitCost = money(d.cost, 'Purchase cost');
    if (!s.trackedQty) s.unitCost = null;
    st('sales').put(s);
    log(st, 'Sale edited', { id: s.productId, name: s.modelName }, s.companyName, null, null,
      `Qty ${old.qty} → ${s.qty}, price ₹${old.price / 100} → ₹${s.price / 100}`, id);
    return s;
  });

  const cancelSale = (id, reason) => run('readwrite', async st => {
    const s = await req(st('sales').get(id));
    if (!s || s.status !== 'active') return;
    await giveBack(st, s.productId, s.trackedQty, 'Sale cancelled', id, s.companyName);
    st('sales').put({ ...s, status: 'cancelled', cancelledAt: Date.now(), cancelReason: clean(reason) });
    log(st, 'Sale cancelled', { id: s.productId, name: s.modelName }, s.companyName, null, null, clean(reason), id);
  });

  /* ---------- settings, reading ---------- */
  const setSetting = (k, value) => run('readwrite', async st => { st('settings').put({ key: k, value }); });

  const all = () => run('readonly', async st => {
    const [companies, products, sales, audit, settings] = await Promise.all(STORES.map(n => req(st(n).getAll())));
    return { companies, products, sales, audit, settings };
  });

  /* ---------- reports ---------- */
  function totals(sales) {
    const t = { count: 0, units: 0, revenue: 0, profit: 0, costedRevenue: 0, costedUnits: 0, untracked: 0 };
    for (const s of sales) {
      if (s.status !== 'active') continue;
      t.count++; t.units += s.qty; t.revenue += s.qty * s.price; t.untracked += s.untrackedQty;
      if (s.unitCost !== null && s.trackedQty > 0) {
        t.costedUnits += s.trackedQty;
        t.costedRevenue += s.trackedQty * s.price;
        t.profit += s.trackedQty * (s.price - s.unitCost);
      }
    }
    return t;
  }

  /* ---------- backup / restore ---------- */
  async function exportData() {
    return { app: 'music-house-stock', format: VERSION, exportedAt: new Date().toISOString(), data: await all() };
  }

  function validateBackup(b) {
    const bad = why => { throw new Error('This is not a valid MUSIC HOUSE backup: ' + why + '. Your data was not changed.'); };
    if (!b || b.app !== 'music-house-stock' || !b.data) bad('wrong file type');
    if (b.format !== VERSION) bad('made by a different app version');
    const d = b.data;
    for (const n of STORES) if (!Array.isArray(d[n])) bad(`"${n}" is missing`);
    const int = v => Number.isInteger(v) && v >= 0;
    const priceOk = v => v === null || int(v);
    const str = v => typeof v === 'string' && v.length > 0;
    for (const n of STORES.slice(0, 4)) {
      const ids = new Set();
      for (const r of d[n]) { if (!r || !int(r.id) || r.id < 1 || ids.has(r.id)) bad(`damaged record id in ${n}`); ids.add(r.id); }
    }
    const cids = new Set(), cnames = new Set(), models = new Set(), tokens = new Set();
    for (const c of d.companies) {
      if (!str(c.name) || c.nameKey !== key(c.name) || cnames.has(c.nameKey)) bad('damaged or repeated company');
      cids.add(c.id); cnames.add(c.nameKey);
    }
    for (const p of d.products) {
      const k = p.companyId + '|' + p.nameKey;
      if (!str(p.name) || p.nameKey !== key(p.name) || models.has(k) || !cids.has(p.companyId) ||
          !int(p.qty) || !priceOk(p.purchase) || !priceOk(p.selling) || !priceOk(p.lowAt)) bad('damaged or repeated product');
      models.add(k);
    }
    for (const s of d.sales) {
      if (!str(s.companyName) || !str(s.modelName) || !str(s.token) || tokens.has(s.token) || !int(s.qty) || s.qty < 1 ||
          !int(s.price) || typeof s.customer !== 'string' || typeof s.phone !== 'string' || !int(s.trackedQty) || !int(s.untrackedQty) || s.trackedQty + s.untrackedQty !== s.qty ||
          !priceOk(s.unitCost) || !Number.isFinite(s.soldAt) || !['active', 'cancelled'].includes(s.status)) bad('damaged sale');
      tokens.add(s.token);
    }
    for (const a of d.audit) if (!Number.isFinite(a.at) || !str(a.type)) bad('damaged history entry');
    for (const s of d.settings) if (!s || !str(s.key)) bad('damaged setting');
    return d;
  }

  // Replaces everything in one transaction: if any part fails, the old data stays.
  async function restore(backup) {
    const d = validateBackup(backup);
    await run('readwrite', async st => {
      for (const n of STORES) { st(n).clear(); for (const r of d[n]) st(n).put(r); }
    });
  }

  return { open, all, key, saveCompany, deleteCompany, addProduct, updateProduct, deleteProduct,
    addSale, editSale, cancelSale, setSetting, totals, exportData, validateBackup, restore };
})();
