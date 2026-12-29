/* MUSIC HOUSE Smart Stock Manager - screens. User text is only ever inserted as text, never as HTML. */
'use strict';
(() => {
  const $ = s => document.querySelector(s);
  let data, ui = { q: '', salesQ: '', period: 'today', from: '', to: '', repPeriod: 'month', repFrom: '', repTo: '', auditN: 30 };

  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === false || v === null || v === undefined) continue;
      if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'class') e.className = v;
      else if (k === 'value') e.value = v;
      else e.setAttribute(k, v === true ? '' : v);
    }
    e.append(...kids.flat().filter(x => x !== null && x !== undefined && x !== false));
    return e;
  }
  const icon = (n, cls = 'ic') => { const s = h('span', { class: cls }); s.innerHTML = ICONS.svg(n); return s; };
  const rs = p => p === null || p === undefined ? '—' : (p < 0 ? '-₹' : '₹') + (Math.abs(p) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  const plain = p => p === null || p === undefined ? '' : String(p / 100);
  const when = t => new Date(t).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const pad = n => String(n).padStart(2, '0');
  const dayStr = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const localInput = t => { const d = new Date(t); return `${dayStr(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const token = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

  function toast(msg, bad) {
    const t = h('div', { class: 'toast' + (bad ? ' bad' : ''), role: 'status' }, msg);
    ($('dialog[open]:last-of-type') || document.body).append(t);
    setTimeout(() => t.remove(), bad ? 6000 : 3000);
  }

  function inRange(t, period, from, to) {
    const d = dayStr(new Date(t)), now = dayStr(new Date());
    if (period === 'today') return d === now;
    if (period === 'month') return d.slice(0, 7) === now.slice(0, 7);
    if (period === 'custom') return (!from || d >= from) && (!to || d <= to);
    return true;
  }

  /* ---------- dialogs ---------- */
  function modal(title, body, okText, onOk, danger) {
    const err = h('p', { class: 'error', role: 'alert' });
    const ok = h('button', { type: 'submit', class: 'btn ' + (danger ? 'danger' : 'gold') }, okText);
    const dlg = h('dialog', {});
    const form = h('form', { novalidate: true, onsubmit: async ev => {
      ev.preventDefault();
      if (ok.disabled) return;
      ok.disabled = true; err.textContent = '';
      try {
        if (await onOk(Object.fromEntries(new FormData(form))) !== false) { dlg.close(); await refresh(); }
      } catch (e) { err.textContent = e.message || String(e); err.scrollIntoView({ block: 'nearest' }); }
      ok.disabled = false;
    } }, h('h2', {}, title), body, err,
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn', onclick: () => dlg.close() }, 'Cancel'), ok));
    dlg.append(form);
    dlg.addEventListener('close', () => dlg.remove());
    document.body.append(dlg);
    dlg.showModal();
    return dlg;
  }
  const ask = (title, text, okText, danger = true) => new Promise(res => {
    let yes = false;
    const d = modal(title, h('p', {}, text), okText, () => { yes = true; }, danger);
    d.addEventListener('close', () => res(yes));
  });
  const field = (label, attrs, hint) => h('label', { class: 'field' }, h('span', {}, label), h('input', attrs), hint && h('small', {}, hint));
  const moneyField = (label, nm, val, hint) => field(label, { name: nm, inputmode: 'decimal', value: val || '', autocomplete: 'off' }, hint);
  const qtyField = (label, nm, val) => field(label, { name: nm, inputmode: 'numeric', value: val ?? '', autocomplete: 'off' });

  /* ---------- forms ---------- */
  function companyForm(c) {
    let chosen = c?.icon || 'speaker';
    const grid = h('div', { class: 'icons' }, ICONS.library.map(n => h('button', { type: 'button', 'aria-label': n, 'data-icon': n,
      class: n === chosen ? 'on' : '', onclick: e => {
        chosen = n; grid.querySelectorAll('button').forEach(b => b.classList.remove('on')); e.currentTarget.classList.add('on');
      } }, icon(n))));
    modal(c ? 'Edit company' : 'Add company',
      [field('Company name', { name: 'name', value: c?.name || '', maxlength: 80, autocomplete: 'off' }), h('p', { class: 'label' }, 'Choose an icon'), grid],
      'Save', async f => { await DB.saveCompany({ id: c?.id, name: f.name, icon: chosen }); toast('Company saved'); });
  }

  async function removeCompany(c) {
    const ps = data.products.filter(p => p.companyId === c.id);
    const ss = data.sales.filter(s => s.companyId === c.id);
    const units = ps.reduce((a, p) => a + p.qty, 0);
    if (await ask(`Delete ${c.name}?`, `This permanently deletes ${ps.length} product(s) with ${units} unit(s) of stock. ${ss.length} sale record(s) will be KEPT in Sales History under the name "${c.name}". This cannot be undone.`, 'Delete company')) {
      await DB.deleteCompany(c.id); location.hash = '#home'; await refresh(); toast('Company deleted');
    }
  }

  function productForm(c, p) {
    const reason = h('div', {}, field('Reason for quantity change', { name: 'reason', maxlength: 120 }, 'Example: recount, damaged, returned to supplier'));
    reason.hidden = true;
    const qf = qtyField(p ? 'Quantity in stock' : 'Quantity', 'qty', p?.qty);
    if (p) qf.querySelector('input').addEventListener('input', e => { reason.hidden = e.target.value === String(p.qty); });
    const body = [
      h('p', { class: 'sub' }, 'Company: ' + c.name),
      field('Product / model name', { name: 'name', value: p?.name || '', maxlength: 80, autocomplete: 'off' }),
      qf, p && reason,
      moneyField('Purchase price per unit (optional)', 'purchase', plain(p?.purchase), 'Leave empty if not known. You can add it later.'),
      moneyField('Selling price (optional)', 'selling', plain(p?.selling)),
      field('Low-stock warning level (optional)', { name: 'lowAt', inputmode: 'numeric', value: p?.lowAt ?? '' }, `Empty = shop default (${lowDefault()})`)];
    modal(p ? 'Edit product' : 'Add product', body, 'Save', async f => {
      if (p) { await DB.updateProduct(p.id, { ...f, wasQty: p.qty }, f.reason); toast('Product updated'); return; }
      const r = await DB.addProduct(c.id, f);
      if (!r.duplicate) { toast('Product added'); return; }
      const d = r.duplicate;
      const yes = await ask('Model already exists', `"${d.name}" already has ${d.qty} in stock. Add ${Number(f.qty)} more (new total ${d.qty + Number(f.qty)})? Any price you typed will replace the old price. No second record is created.`, 'Add to existing', false);
      if (!yes) return false;
      await DB.addProduct(c.id, f, true); toast('Quantity added to existing model');
    });
  }

  function saleForm(sale, preset = {}) {
    const tk = token();
    const companies = h('datalist', { id: 'dl-c' }, data.companies.map(c => h('option', { value: c.name })));
    const models = h('datalist', { id: 'dl-m' });
    const info = h('p', { class: 'stockinfo' });
    const cf = field('Company', { name: 'company', list: 'dl-c', value: sale?.companyName || preset.company || '', autocomplete: 'off', maxlength: 80 });
    const mf = field('Product / model', { name: 'model', list: 'dl-m', value: sale?.modelName || preset.model || '', autocomplete: 'off', maxlength: 80 });
    const qf = qtyField('Quantity sold', 'qty', sale?.qty ?? 1);
    const update = () => {
      const [cn, mn, q] = [cf, mf, qf].map(x => x.querySelector('input').value);
      const c = data.companies.find(x => x.nameKey === DB.key(cn));
      models.replaceChildren(...data.products.filter(p => p.companyId === c?.id).map(p => h('option', { value: p.name })));
      const p = c && data.products.find(x => x.companyId === c.id && x.nameKey === DB.key(mn));
      if (sale) info.textContent = `This sale: ${sale.trackedQty} from stock, ${sale.untrackedQty} untracked.` + (p ? ` In stock now: ${p.qty}.` : '');
      else if (!cn || !mn) info.textContent = '';
      else if (!p) info.textContent = 'Not in inventory. The sale will be saved as untracked.';
      else {
        const n = Number(q) || 0;
        info.textContent = `In stock: ${p.qty}.` + (n > p.qty ? ` Only ${p.qty} will be deducted; ${n - p.qty} will be marked untracked.` : n > 0 ? ` After sale: ${p.qty - n}.` : '') +
          (p.selling !== null ? ` List price ${rs(p.selling)}.` : '');
      }
    };
    const body = h('div', { oninput: update },
      cf, companies, mf, models, qf, info,
      moneyField('Actual selling price per unit (₹)', 'price', plain(sale?.price), 'Type the price actually charged.'),
      field('Customer name (optional)', { name: 'customer', value: sale?.customer || '', maxlength: 80, autocomplete: 'off' }),
      field('Customer phone (optional)', { name: 'phone', type: 'tel', value: sale?.phone || '', autocomplete: 'off' }),
      field('Sale date and time', { name: 'soldAt', type: 'datetime-local', value: localInput(sale?.soldAt ?? Date.now()) }),
      sale && sale.trackedQty > 0 && moneyField('Purchase cost per unit (for profit)', 'cost', plain(sale.unitCost), 'Ignored if you change the company or model.'));
    update();
    modal(sale ? 'Edit sale' : 'New sale', body, sale ? 'Save changes' : 'Save sale', async f => {
      if (sale) { await DB.editSale(sale.id, f); toast('Sale updated'); return; }
      const twin = data.sales.find(s => s.status === 'active' && Date.now() - s.createdAt < 120000 && DB.key(s.companyName) === DB.key(f.company) &&
        DB.key(s.modelName) === DB.key(f.model) && s.qty === Number(f.qty) && s.price === Math.round(Number(f.price.replace(/,/g, '')) * 100));
      if (twin && !await ask('Save again?', 'The same sale was saved less than 2 minutes ago. Is this a second sale?', 'Yes, save it', false)) return false;
      const s = await DB.addSale(f, tk);
      toast(s.untrackedQty ? `Sale saved. ${s.untrackedQty} unit(s) untracked.` : 'Sale saved. Stock updated.');
    });
  }

  function cancelSale(s) {
    modal('Cancel this sale?', [h('p', {}, `${s.companyName} ${s.modelName} × ${s.qty}. ${s.trackedQty} unit(s) will return to stock (if the product still exists). The record stays, marked cancelled.`),
      field('Reason (optional)', { name: 'reason', maxlength: 120 })], 'Cancel sale', async f => { await DB.cancelSale(s.id, f.reason); toast('Sale cancelled'); }, true);
  }

  /* ---------- screens ---------- */
  const lowDefault = () => data.settings.find(s => s.key === 'lowStock')?.value ?? 2;
  const isLow = p => p.qty <= (p.lowAt ?? lowDefault());
  const stat = (label, value, note) => h('div', { class: 'stat' }, h('small', {}, label), h('b', {}, value), note && h('small', {}, note));
  const empty = text => h('p', { class: 'empty' }, text);

  function home() {
    const today = DB.totals(data.sales.filter(s => inRange(s.soldAt, 'today')));
    const month = DB.totals(data.sales.filter(s => inRange(s.soldAt, 'month')));
    return [
      h('div', { class: 'stats' }, stat("Today's sales", rs(today.revenue), `${today.units} unit(s)`), stat('This month', rs(month.revenue), `${month.units} unit(s)`)),
      h('div', { class: 'row head' }, h('h2', {}, 'Companies'), h('button', { class: 'btn gold', onclick: () => companyForm() }, '+ Add company')),
      data.companies.length ? h('div', { class: 'grid' }, [...data.companies].sort((a, b) => a.name.localeCompare(b.name)).map(c => {
        const ps = data.products.filter(p => p.companyId === c.id);
        return h('a', { class: 'card company', href: '#company/' + c.id }, icon(c.icon, 'ic big'), h('b', {}, c.name),
          h('small', {}, `${ps.length} model(s) · ${ps.reduce((a, p) => a + p.qty, 0)} in stock`));
      })) : empty('No companies yet. Tap "+ Add company" to begin.')];
  }

  function company(id) {
    const c = data.companies.find(x => x.id === id);
    if (!c) return home();
    const list = h('div', {});
    const draw = () => {
      const ps = data.products.filter(p => p.companyId === id && p.nameKey.includes(ui.q ? DB.key(ui.q) : '')).sort((a, b) => a.name.localeCompare(b.name));
      list.replaceChildren(...(ps.length ? ps.map(p => h('article', { class: 'card' },
        h('div', { class: 'row' }, h('h3', {}, p.name), h('span', { class: 'qty' + (isLow(p) ? ' low' : '') }, `${p.qty} in stock`)),
        h('p', { class: 'sub' }, `Purchase: ${p.purchase === null ? 'pending' : rs(p.purchase)} · Selling: ${rs(p.selling)}`),
        h('div', { class: 'actions' },
          h('button', { class: 'btn gold', onclick: () => saleForm(null, { company: c.name, model: p.name }) }, 'Sell'),
          h('button', { class: 'btn', onclick: () => productForm(c, p) }, 'Edit / adjust'),
          h('button', { class: 'btn danger', onclick: async () => {
            if (await ask(`Delete ${p.name}?`, `${p.qty} unit(s) of stock will be removed. Past sales are kept, but cancelling them will no longer return stock. This cannot be undone.`, 'Delete product')) {
              await DB.deleteProduct(p.id); await refresh(); toast('Product deleted');
            }
          } }, 'Delete')))) : [empty(ui.q ? 'No model matches.' : 'No products yet.')]));
    };
    draw();
    return [
      h('a', { class: 'back', href: '#home' }, '‹ All companies'),
      h('div', { class: 'row head' }, h('h2', {}, icon(c.icon), ' ', c.name)),
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => companyForm(c) }, 'Edit name / icon'),
        h('button', { class: 'btn danger', onclick: () => removeCompany(c) }, 'Delete company')),
      h('button', { class: 'btn gold wide', onclick: () => productForm(c) }, '+ Add product'),
      h('input', { class: 'search', type: 'search', placeholder: 'Search models', value: ui.q, oninput: e => { ui.q = e.target.value; draw(); } }),
      list];
  }

  function periodPicker(p, from, to, onChange, allowAll = true) {
    const opts = [['today', 'Today'], ['month', 'This month'], ...(allowAll ? [['all', 'All']] : []), ['custom', 'Dates']];
    return h('div', {}, h('div', { class: 'chips' }, opts.map(([v, l]) => h('button', { class: p === v ? 'on' : '', onclick: () => onChange(v, from, to) }, l))),
      p === 'custom' && h('div', { class: 'two' },
        field('From', { type: 'date', value: from, onchange: e => onChange(p, e.target.value, to) }),
        field('To', { type: 'date', value: to, onchange: e => onChange(p, from, e.target.value) })));
  }

  function sales() {
    const list = h('div', {}), sum = h('div', { class: 'stats' });
    const draw = () => {
      const q = ui.salesQ.trim().toLowerCase();
      const rows = data.sales.filter(s => inRange(s.soldAt, ui.period, ui.from, ui.to) &&
        (!q || [s.companyName, s.modelName, s.customer, s.phone, `${s.companyName} ${s.modelName}`].some(v => v.toLowerCase().includes(q))))
        .sort((a, b) => b.soldAt - a.soldAt);
      const t = DB.totals(rows);
      sum.replaceChildren(stat('Total', rs(t.revenue), `${t.count} sale(s)`), stat('Units', String(t.units), `${t.untracked} untracked`));
      list.replaceChildren(...(rows.length ? rows.slice(0, 300).map(s => h('article', { class: 'card sale' + (s.status === 'cancelled' ? ' cancelled' : '') },
        h('div', { class: 'row' }, h('h3', {}, `${s.companyName} ${s.modelName}`), h('b', {}, rs(s.qty * s.price))),
        h('p', { class: 'sub' }, `${s.qty} × ${rs(s.price)} · ${when(s.soldAt)}`),
        (s.customer || s.phone) && h('p', { class: 'sub' }, [s.customer, s.phone].filter(Boolean).join(' · ')),
        s.untrackedQty > 0 && h('span', { class: 'tag' }, `${s.untrackedQty} untracked`),
        s.status === 'cancelled' ? h('span', { class: 'tag red' }, 'Cancelled' + (s.cancelReason ? ': ' + s.cancelReason : ''))
          : h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => saleForm(s) }, 'Edit'),
            h('button', { class: 'btn danger', onclick: () => cancelSale(s) }, 'Cancel sale')))) : [empty('No sales for this selection.')]),
        ...(rows.length > 300 ? [empty('Showing the latest 300. Narrow the dates or search.')] : []));
    };
    draw();
    return [h('h2', {}, 'Sales history'), h('button', { class: 'btn gold wide', onclick: () => saleForm() }, '+ New sale'),
      h('input', { class: 'search', type: 'search', placeholder: 'Search company, model, customer, phone', value: ui.salesQ, oninput: e => { ui.salesQ = e.target.value; draw(); } }),
      periodPicker(ui.period, ui.from, ui.to, (p, f, t) => { ui.period = p; ui.from = f; ui.to = t; render(); }), sum, list];
  }

  function table(head, rows) {
    return rows.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, head.map(x => h('th', {}, x)))),
      h('tbody', {}, rows.map(r => h('tr', {}, r.map(x => h('td', {}, String(x)))))))) : empty('Nothing to show.');
  }

  function reports() {
    const cname = id => data.companies.find(c => c.id === id)?.name || '';
    const today = DB.totals(data.sales.filter(s => inRange(s.soldAt, 'today')));
    const month = DB.totals(data.sales.filter(s => inRange(s.soldAt, 'month')));
    const rows = data.sales.filter(s => s.status === 'active' && inRange(s.soldAt, ui.repPeriod, ui.repFrom, ui.repTo));
    const t = DB.totals(rows);
    const group = fn => {
      const m = new Map();
      for (const s of rows) { const [k, label] = fn(s); (m.get(k) || m.set(k, { label, rows: [] }).get(k)).rows.push(s); }
      return [...m.values()].map(g => ({ label: g.label, ...DB.totals(g.rows) })).sort((a, b) => b.revenue - a.revenue)
        .map(g => [g.label, g.units, rs(g.revenue), g.costedUnits ? rs(g.profit) : '—']);
    };
    const value = data.products.reduce((a, p) => a + (p.purchase === null ? 0 : p.qty * p.purchase), 0);
    const pending = data.products.filter(p => p.purchase === null);
    const low = data.products.filter(isLow).sort((a, b) => a.qty - b.qty);
    const audit = [...data.audit].reverse();
    const sec = (title, ...kids) => h('section', {}, h('h3', {}, title), ...kids);
    return [h('h2', {}, 'Dashboard'),
      h('div', { class: 'stats' },
        stat("Today's sales", rs(today.revenue)), stat('This month', rs(month.revenue)),
        stat('Products', String(data.products.length)), stat('Units in stock', String(data.products.reduce((a, p) => a + p.qty, 0))),
        stat('Stock purchase value', rs(value), pending.length ? `${pending.length} without price, not counted` : ''),
        stat('Untracked units sold', String(DB.totals(data.sales).untracked), 'all time')),
      sec('Sales and profit', periodPicker(ui.repPeriod, ui.repFrom, ui.repTo, (p, f, x) => { ui.repPeriod = p; ui.repFrom = f; ui.repTo = x; render(); }),
        h('div', { class: 'stats' }, stat('Sales', rs(t.revenue), `${t.units} unit(s)`),
          stat('Estimated profit', t.costedUnits ? rs(t.profit) : '—', `on ${rs(t.costedRevenue)} of sales`)),
        h('p', { class: 'sub' }, `${rs(t.revenue - t.costedRevenue)} of sales is left out of profit (untracked, or purchase price not known).`)),
      sec('Company-wise sales', table(['Company', 'Units', 'Sales', 'Profit'], group(s => [DB.key(s.companyName), s.companyName]))),
      sec('Product-wise sales', table(['Product', 'Units', 'Sales', 'Profit'], group(s => [DB.key(s.companyName) + '|' + DB.key(s.modelName), `${s.companyName} ${s.modelName}`]))),
      sec(`Low stock (${low.length})`, table(['Company', 'Model', 'Qty'], low.map(p => [cname(p.companyId), p.name, p.qty]))),
      sec(`Purchase price pending (${pending.length})`, pending.length ? pending.map(p => h('button', { class: 'btn wide left', onclick: () => productForm(data.companies.find(c => c.id === p.companyId), p) }, `${cname(p.companyId)} ${p.name} — add price`)) : empty('All products have a price.')),
      sec('Stock history (audit trail)', audit.length ? audit.slice(0, ui.auditN).map(a => h('div', { class: 'log' },
        h('b', {}, `${a.type}: ${a.companyName || ''} ${a.modelName}`),
        h('small', {}, [when(a.at), a.before === null ? null : `stock ${a.before} → ${a.after}`, a.reason].filter(Boolean).join(' · ')))) : empty('No changes yet.'),
        audit.length > ui.auditN && h('button', { class: 'btn wide', onclick: () => { ui.auditN += 100; render(); } }, 'Show more'))];
  }

  async function download() {
    const b = await DB.exportData();
    const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(b)], { type: 'application/json' })),
      download: `music-house-backup-${localInput(Date.now()).replace(/[:T]/g, '-')}.json` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    await DB.setSetting('lastBackup', Date.now()); await refresh();
  }

  async function importFile(file) {
    try {
      if (file.size > 50e6) throw new Error('File is too large to be a backup.');
      let b;
      try { b = JSON.parse(await file.text()); } catch { throw new Error('This file is damaged or is not a backup. Your data was not changed.'); }
      const d = DB.validateBackup(b);
      const ok = await ask('Replace all data?', `Backup of ${b.exportedAt ? when(b.exportedAt) : 'unknown date'}: ${d.companies.length} companies, ${d.products.length} products, ${d.sales.length} sales. It will REPLACE what is on this phone now (${data.companies.length} companies, ${data.products.length} products, ${data.sales.length} sales).`, 'Replace with backup');
      if (!ok) return toast('Restore cancelled. Nothing changed.');
      await DB.restore(b); await refresh(); toast('Backup restored successfully.');
    } catch (e) { toast(e.message, true); }
  }

  function backup() {
    const last = data.settings.find(s => s.key === 'lastBackup')?.value;
    const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: e => { const f = e.target.files[0]; e.target.value = ''; if (f) importFile(f); } });
    return [h('h2', {}, 'Backup and settings'),
      h('article', { class: 'card' }, h('h3', {}, 'Backup'),
        h('p', { class: 'sub' }, last ? 'Last backup made: ' + when(last) : 'No backup made yet.'),
        h('p', {}, 'Data is stored only on this phone. There is no cloud backup. Export often and keep a copy in Google Drive or send it to yourself.'),
        h('button', { class: 'btn gold wide', onclick: () => download().then(() => toast('Backup file created. Check Downloads.')).catch(e => toast('Backup failed: ' + e.message, true)) }, 'Export backup'),
        h('button', { class: 'btn wide', onclick: () => file.click() }, 'Restore from backup'), file),
      h('article', { class: 'card' }, h('h3', {}, 'Low-stock level'),
        h('p', { class: 'sub' }, `A product is "low" at ${lowDefault()} units or fewer.`),
        h('button', { class: 'btn wide', onclick: () => modal('Low-stock level', qtyField('Warn at this quantity or fewer', 'n', lowDefault()), 'Save', async f => {
          if (!/^\d{1,6}$/.test(f.n)) throw new Error('Enter a whole number.');
          await DB.setSetting('lowStock', Number(f.n));
        }) }, 'Change')),
      h('article', { class: 'card' }, h('h3', {}, 'Install on this phone'),
        h('p', {}, matchMedia('(display-mode: standalone)').matches ? 'You are using the installed app.' : 'In Chrome, open the ⋮ menu and choose "Install app" or "Add to Home screen" → Install.'),
        installEvent && h('button', { class: 'btn gold wide', onclick: install }, 'Install app'),
        h('p', { class: 'sub', id: 'offline' }, navigator.serviceWorker?.controller ? 'Offline use: ready ✓' : 'Offline use: preparing… keep internet on, then reopen once.'))];
  }

  let installEvent = null;
  async function install() { const e = installEvent; installEvent = null; await e.prompt(); render(); }
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvent = e; $('#install').hidden = false; if (data) render(); });
  addEventListener('appinstalled', () => { installEvent = null; $('#install').hidden = true; toast('App installed'); });

  function render() {
    if (!data) return; // database still opening
    const [page, arg] = location.hash.slice(1).split('/');
    const view = page === 'company' ? company(Number(arg)) : ({ sales, reports, backup }[page] || home)();
    $('main').replaceChildren(...view.flat().filter(Boolean));
    document.querySelectorAll('nav a').forEach(a => a.classList.toggle('on', a.hash === '#' + (page === 'company' || !page ? 'home' : page)));
  }
  async function refresh() { data = await DB.all(); render(); }

  async function start() {
    document.querySelectorAll('[data-nav]').forEach(e => e.prepend(icon(e.dataset.nav)));
    $('#sell').addEventListener('click', () => data && saleForm());
    $('#install').addEventListener('click', () => installEvent && install());
    const net = () => { $('#net').hidden = navigator.onLine; };
    addEventListener('online', net); addEventListener('offline', net); net();
    addEventListener('hashchange', () => { ui.q = ''; document.querySelectorAll('dialog').forEach(d => d.close()); render(); scrollTo(0, 0); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden && data && !$('dialog')) refresh(); });
    try { await refresh(); navigator.storage?.persist?.(); }
    catch (e) { $('main').replaceChildren(empty('The database could not be opened: ' + e.message + ' (Do not use Incognito mode.)')); }

    if ('serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.register('./sw.js');
        const offer = w => { const b = $('#update'); b.hidden = false; b.onclick = () => w.postMessage('update'); };
        if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
        reg.addEventListener('updatefound', () => { const w = reg.installing; w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w); }); });
        const had = !!navigator.serviceWorker.controller;
        navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) location.reload(); else if (data && !$('dialog')) render(); });
      } catch (e) { toast('Offline mode could not start: ' + e.message, true); }
    }
  }
  start();
})();
