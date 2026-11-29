/* Festival Bio Guera — tableau de bord billetterie (organisation)
   Lit /admin/* de l'API (en-tête X-Admin-Pin). Rafraîchi toutes les 10 s tant que l'onglet est visible. */
(() => {
  'use strict';
  const B = window.FBG.billetterie;
  const API = (B.api || '').replace(/\/$/, '');
  const NAMES = Object.fromEntries(B.categories.map((c) => [c.id, c.nom]));
  const $ = (s, c = document) => c.querySelector(s);
  const ss = {
    get: (k) => { try { return sessionStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { sessionStorage.setItem(k, v); } catch { /* */ } },
  };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf = new Intl.NumberFormat('fr-FR');
  const hm = (iso) => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Porto-Novo' });
  const dt = (iso) => new Date(iso).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Porto-Novo' });
  const ago = (iso) => {
    const s = Math.round((Date.now() - new Date(iso)) / 1000);
    if (s < 60) return 'à l’instant';
    if (s < 3600) return `il y a ${Math.round(s / 60)} min`;
    if (s < 86400) return `il y a ${Math.round(s / 3600)} h`;
    return `le ${dt(iso)}`;
  };

  let pin = ss.get('fbg.admin');
  let timer = null;
  let lastOk = 0;

  async function call(path, as = 'json') {
    const r = await fetch(API + path, { headers: { 'X-Admin-Pin': pin } });
    if (r.status === 401) throw Object.assign(new Error('pin'), { pin: true });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return as === 'blob' ? r.blob() : r.json();
  }

  /* ---------- Connexion ---------- */
  const setup = $('[data-setup]');
  const dash = $('[data-dash]');
  $('[data-setup-form]').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('[data-setup-err]');
    if (!API) { err.textContent = 'API non configurée (js/data.js → billetterie.api).'; return; }
    pin = e.target.elements.pin.value.trim();
    if (!pin) { err.textContent = 'Saisissez le code organisation.'; return; }
    err.textContent = 'Vérification…';
    try {
      await call('/admin/stats');
      err.textContent = '';
      ss.set('fbg.admin', pin);
      open();
    } catch (x) {
      err.textContent = x.pin ? 'Code organisation incorrect.' : 'Serveur injoignable. Vérifiez la connexion.';
    }
  });
  $('[data-quit]').addEventListener('click', () => {
    clearTimeout(timer);
    ss.set('fbg.admin', '');
    pin = '';
    dash.hidden = true;
    setup.hidden = false;
  });

  function open() {
    setup.hidden = true;
    dash.hidden = false;
    refresh();
    loadGuichet();
  }

  /* ---------- Rendu ---------- */
  function paint(d) {
    const tot = d.tiers.reduce((a, t) => ({
      tickets: a.tickets + t.tickets, revenue: a.revenue + t.revenue, entered: a.entered + t.entered, revoked: a.revoked + t.revoked,
    }), { tickets: 0, revenue: 0, entered: 0, revoked: 0 });
    const valid = tot.tickets - tot.revoked;
    $('[data-k-sold]').textContent = nf.format(tot.tickets);
    $('[data-k-sold-sub]').textContent = tot.revoked ? `dont ${nf.format(tot.revoked)} annulé${tot.revoked > 1 ? 's' : ''}` : 'toutes catégories';
    $('[data-k-rev]').textContent = nf.format(tot.revenue);
    const g = d.guichet || { tickets: 0, revenue: 0 };
    $('[data-k-rev-sub]').textContent = g.tickets ? `F CFA, dont ${nf.format(g.revenue)} F au guichet (${nf.format(g.tickets)} billet${g.tickets > 1 ? 's' : ''})` : 'F CFA encaissés via Chariow';
    $('[data-k-in]').textContent = nf.format(tot.entered);
    $('[data-k-in-sub]').textContent = valid ? `${Math.round((tot.entered / valid) * 100)} % des billets valides` : 'aucun billet valide';
    $('[data-k-pace]').textContent = nf.format(d.last15min);

    $('[data-tiers]').innerHTML = d.tiers.map((t) => {
      const v = t.tickets - t.revoked;
      const pct = v ? Math.round((t.entered / v) * 100) : 0;
      return `<tr>
        <th scope="row"><span class="adm__sw adm__sw--${esc(t.tier)}" aria-hidden="true"></span>${esc(NAMES[t.tier] || t.tier)}</th>
        <td>${nf.format(t.tickets)}${t.revoked ? ` <small>(${t.revoked} annulé${t.revoked > 1 ? 's' : ''})</small>` : ''}</td>
        <td>${nf.format(t.revenue)} F</td>
        <td>${nf.format(t.entered)}</td>
        <td class="adm__bar-col"><span class="adm__bar"><span style="--p:${pct}%"></span></span><span class="adm__pct">${pct} %</span></td>
      </tr>`;
    }).join('');

    $('[data-feed]').innerHTML = d.recent.length
      ? d.recent.map((r) => `<li>
          <time datetime="${esc(r.at)}">${hm(r.at)}</time>
          <span class="adm__sw adm__sw--${esc(r.tier)}" aria-label="${esc(NAMES[r.tier] || r.tier)}"></span>
          <span class="adm__feed-name">${esc(r.holder || r.key)}</span>
          <span class="adm__feed-gate">${esc(r.gate)}</span>
        </li>`).join('')
      : '<li class="adm__empty">Aucune entrée pour l’instant.</li>';

    const s = d.sync;
    const sync = $('[data-sync]');
    const parts = [
      s.last_pulse_at ? `Dernière notification Chariow : ${ago(s.last_pulse_at)}` : 'Aucune notification Chariow reçue pour l’instant',
      `Activations Chariow en attente : ${s.pending}`,
    ];
    if (s.failed) parts.push(`en échec : ${s.failed} (voir ci-dessous)`);
    sync.textContent = parts.join(' · ');
    sync.classList.toggle('is-warn', s.failed > 0);
    if (s.failed) loadErrors(); else $('[data-errors]').hidden = true;
  }

  async function loadErrors() {
    try {
      const { jobs } = await call('/admin/sync-errors');
      const ul = $('[data-errors]');
      ul.hidden = !jobs.length;
      ul.innerHTML = jobs.map((j) => `<li><code>${esc(j.key)}</code> ${esc(j.last_error || '')} <small>${j.failed_at ? dt(j.failed_at) : ''}</small></li>`).join('');
    } catch { /* non bloquant */ }
  }

  function live(ok) {
    const el = $('[data-live]');
    el.classList.toggle('is-off', !ok);
    $('[data-live-text]').textContent = ok
      ? `En direct · ${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`
      : `Hors ligne · dernière mise à jour ${lastOk ? ago(new Date(lastOk).toISOString()) : 'jamais'}`;
  }

  async function refresh() {
    clearTimeout(timer);
    try {
      paint(await call('/admin/stats'));
      lastOk = Date.now();
      live(true);
    } catch (x) {
      if (x.pin) { $('[data-quit]').click(); $('[data-setup-err]').textContent = 'Code organisation modifié : reconnectez-vous.'; return; }
      live(false);
    }
    if (document.visibilityState === 'visible') timer = setTimeout(refresh, 10000);
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !dash.hidden) refresh(); });

  /* ---------- Recherche ---------- */
  const STATUS = { valid: ['valid', 'Valide'], used: ['used', 'Entré'], revoked: ['used', 'Annulé'], expired: ['used', 'Expiré'] };
  $('[data-search]').addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = e.target.elements.q.value.trim();
    const out = $('[data-results]');
    if (q.length < 3) { out.innerHTML = '<li class="adm__empty">Saisissez au moins 3 caractères.</li>'; return; }
    out.innerHTML = '<li class="adm__empty">Recherche…</li>';
    try {
      const { results } = await call(`/admin/search?q=${encodeURIComponent(q)}`);
      out.innerHTML = results.length ? results.map((t) => {
        const [kind, label] = STATUS[t.status] || STATUS.valid;
        const scans = (t.scans || []).map((s) => `${dt(s.at)} · ${esc(s.gate)}`).join('<br>');
        return `<li>
          <div class="adm__res-head"><b>${esc(t.holder || '—')}</b><span class="chip chip--${kind}">${label}${t.entries.max > 1 ? ` ${t.entries.used}/${t.entries.max}` : ''}</span></div>
          <p><span class="adm__sw adm__sw--${esc(t.tier)}" aria-hidden="true"></span>${esc(NAMES[t.tier] || t.tier)} · <code>${esc(t.key)}</code></p>
          <p>${esc(t.email)}${t.issued_at ? ` · acheté le ${dt(t.issued_at)}` : ''}</p>
          ${scans ? `<p class="adm__res-scans">${scans}</p>` : ''}
        </li>`;
      }).join('') : '<li class="adm__empty">Aucun billet trouvé.</li>';
    } catch {
      out.innerHTML = '<li class="adm__empty">Recherche impossible pour le moment.</li>';
    }
  });

  /* ---------- Billet guichet (payé hors ligne) ---------- */
  const CATS = Object.fromEntries(B.categories.map((c) => [c.id, c]));
  async function send(path, body) {
    const r = await fetch(API + path, { method: 'POST', headers: { 'X-Admin-Pin': pin, 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
    const data = await r.json().catch(() => ({}));
    if (r.status === 401) throw Object.assign(new Error('pin'), { pin: true });
    return { ok: r.ok, status: r.status, data };
  }
  const ticketUrl = (key) => new URL(`billet.html?k=${encodeURIComponent(key)}`, location.href).href;
  // WhatsApp veut l'indicatif sans « + » : 01 97 00 00 00 (Bénin, 10 chiffres) → 2290197000000
  function waNumber(raw) {
    let d = String(raw || '').replace(/[^\d+]/g, '');
    if (d.startsWith('+')) return d.slice(1);
    if (d.startsWith('00')) return d.slice(2);
    if (d.length === 10 || d.length === 8) return `229${d}`;
    return d;
  }
  function message(t) {
    const first = String(t.holder || '').trim().split(/\s+/)[0];
    return [
      `Bonjour${first ? ` ${first}` : ''}, voici votre billet ${NAMES[t.tier] || t.tier} pour le Festival Bio Guéra, vendredi 18 décembre 2026 à Porto-Novo.`,
      '',
      `N° de billet : ${t.key}`,
      `Votre billet avec son QR code : ${ticketUrl(t.key)}`,
      '',
      'Présentez le QR code à l’entrée. Ce n° vous ouvre aussi le classement de la fête foraine.',
    ].join('\n');
  }
  const waHref = (t) => `https://wa.me/${t.phone ? waNumber(t.phone) : ''}?text=${encodeURIComponent(message(t))}`;
  async function copy(text, btn) {
    try { await navigator.clipboard.writeText(text); } catch {
      const ta = Object.assign(document.createElement('textarea'), { value: text });
      document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove();
    }
    const span = btn.querySelector('span') || btn;
    const was = span.textContent;
    span.textContent = 'Copié';
    setTimeout(() => { span.textContent = was; }, 1600);
  }
  const actions = (t) => `
    <a class="btn btn--light btn--sm" href="${esc(waHref(t))}" target="_blank" rel="noopener"><span>WhatsApp</span></a>
    <button class="btn btn--ghost btn--sm" type="button" data-copy="${esc(t.key)}"><span>Copier le message</span></button>`;

  const gForm = $('[data-gch]');
  const gTier = $('[data-gch-tier]');
  const gAmount = $('[data-gch-amount]');
  let amountTouched = false;
  gTier.innerHTML = B.categories.map((c) => `<option value="${esc(c.id)}">${esc(c.nom)} · ${nf.format(c.prix)} F</option>`).join('');
  const fillAmount = () => { if (!amountTouched) gAmount.value = (CATS[gTier.value] || {}).prix ?? ''; };
  gTier.addEventListener('change', fillAmount);
  gAmount.addEventListener('input', () => { amountTouched = gAmount.value !== ''; });
  fillAmount();

  const known = new Map();   // clé → billet, pour les boutons de la liste
  function paintGuichet(list) {
    list.forEach((t) => known.set(t.key, t));
    $('[data-gch-list]').innerHTML = list.length ? list.map((t) => {
      const [kind, label] = STATUS[t.status] || STATUS.valid;
      const cancel = t.status === 'valid' && !t.entries.used;
      return `<li class="gch__item${t.status === 'revoked' ? ' is-off' : ''}">
        <div class="adm__res-head"><b>${esc(t.holder)}</b><span class="chip chip--${kind}">${label}</span></div>
        <p><span class="adm__sw adm__sw--${esc(t.tier)}" aria-hidden="true"></span>${esc(NAMES[t.tier] || t.tier)} · <code>${esc(t.key)}</code></p>
        <p class="gch__meta">${t.amount != null ? `${nf.format(t.amount)} F` : 'montant non saisi'}${t.phone ? ` · ${esc(t.phone)}` : ''} · ${dt(t.issued_at)}</p>
        ${t.status === 'revoked' ? '' : `<div class="gch__acts">${actions(t)}${cancel ? `<button class="gch__cancel" type="button" data-cancel="${esc(t.key)}">Annuler</button>` : ''}</div>`}
      </li>`;
    }).join('') : '<li class="adm__empty">Aucun billet guichet pour l’instant.</li>';
  }
  async function loadGuichet() {
    try { paintGuichet((await call('/admin/guichet')).tickets); } catch { /* la liste reviendra au prochain essai */ }
  }

  gForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = gForm.elements;
    const go = $('[data-gch-go]');
    const err = $('[data-gch-err]');
    gForm.querySelectorAll('.field.is-err').forEach((x) => x.classList.remove('is-err'));
    err.textContent = '';
    const fieldErr = (name, msg) => {
      const em = gForm.querySelector(`[data-err="${name}"]`);
      if (!em) { err.textContent = msg; return; }
      em.textContent = msg;
      em.closest('.field').classList.add('is-err');
      if (name === 'key') gForm.querySelector('.gch__more').open = true;
      f[name].focus();
    };
    if (!f.holder.value.trim()) return fieldErr('holder', 'Le nom figure sur le billet : obligatoire.');
    if (go.disabled) return;
    go.disabled = true;
    go.classList.add('is-loading');
    try {
      const r = await send('/admin/guichet', {
        holder: f.holder.value, phone: f.phone.value, tier: f.tier.value, amount: f.amount.value, key: f.key.value,
      });
      if (!r.ok) {
        if (r.data.field) fieldErr(r.data.field, r.data.error);
        else err.textContent = r.data.error || 'Création impossible pour le moment.';
        return;
      }
      const t = r.data.ticket;
      known.set(t.key, t);
      const done = $('[data-gch-done]');
      done.innerHTML = `
        <p class="gch__ok">Billet créé pour <b>${esc(t.holder)}</b> · ${esc(NAMES[t.tier] || t.tier)}</p>
        <p class="gch__key">${esc(t.key)}</p>
        <div class="gch__acts">${actions(t)}<a class="btn btn--ghost btn--sm" href="${esc(ticketUrl(t.key))}" target="_blank" rel="noopener"><span>Voir le billet</span></a></div>
        ${t.phone ? '' : '<p class="gch__meta">Pas de numéro : WhatsApp vous laissera choisir le contact.</p>'}`;
      done.hidden = false;
      done.focus();
      const tier = f.tier.value;
      gForm.reset();
      f.tier.value = tier;
      amountTouched = false;
      fillAmount();
      gForm.querySelector('.gch__more').open = false;
      loadGuichet();
      refresh();
    } catch (x) {
      if (x.pin) { $('[data-quit]').click(); return; }
      err.textContent = 'Serveur injoignable. Le billet n’a pas été créé.';
    } finally {
      go.disabled = false;
      go.classList.remove('is-loading');
    }
  });

  $('.gch').addEventListener('click', async (e) => {
    const c = e.target.closest('[data-copy]');
    if (c) { const t = known.get(c.dataset.copy); if (t) copy(message(t), c); return; }
    const x = e.target.closest('[data-cancel]');
    if (!x) return;
    const t = known.get(x.dataset.cancel);
    if (!t || !confirm(`Annuler le billet ${t.key} de ${t.holder} ?\nIl ne pourra plus servir à l’entrée et sort de la recette.`)) return;
    x.disabled = true;
    try {
      const r = await send(`/admin/guichet/${encodeURIComponent(t.key)}/cancel`);
      if (!r.ok) alert(r.data.error || 'Annulation impossible.');
      loadGuichet();
      refresh();
    } catch { alert('Serveur injoignable.'); x.disabled = false; }
  });

  /* ---------- Export ---------- */
  $('[data-export]').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.classList.add('is-loading');
    try {
      const blob = await call('/admin/export.csv', 'blob');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `billets-bioguera-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.append(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    } catch { alert('Export impossible pour le moment.'); }
    btn.classList.remove('is-loading');
  });

  if (pin && API) open();
})();
