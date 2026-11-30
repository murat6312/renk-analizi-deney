import { CRITERIA, summarize } from '/lib/stats.js';
import { analyzePhoto, loadModels } from './analyze.js';

const params = new URLSearchParams(location.search);
const photoSet = params.get('set') || 'foto';
const showThumbs = params.get('thumbs') !== '0';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, children = []) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

const REASONS = {
  'no-face': 'yüz bulunamadı',
  'no-skin': 'cilt bölgesi okunamadı',
  'no-chest': 'göğüs kadrajda değil (kâğıt için yer yok)',
  'no-paper': 'kâğıt bulunamadı (çok parlak, patlamış ya da gölgeli olabilir)',
  'paper-dark': 'kâğıt ciltten parlak değil (kâğıt gölgede kalmış olabilir)',
  unreadable: 'dosya açılamadı',
};
const VERDICTS = {
  pass: ['GEÇTİ', 'Kalibrasyon sonucu ışıktan bağımsız kılıyor ve kalibrasyonsuz ölçümden belirgin iyi.'],
  fail: ['KALDI', 'Kalibre edilmiş ölçüm hâlâ ışığa göre değişiyor.'],
  'no-gain': ['FARK YOK', 'Kalibre ölçüm tutarlı, ama kalibrasyonsuz ölçüm de neredeyse aynı tutarlılıkta.'],
  insufficient: [
    'VERİ YETERSİZ',
    `Hüküm için en az ${CRITERIA.minPersons} kişi ve kişi başına en az ${CRITERIA.minConditions} ışık koşulu gerekir.`,
  ],
};

const num = (v, digits = 1) => (v === null || v === undefined ? '—' : v.toFixed(digits));
const pct = (v) => (v === null || v === undefined ? '—' : `%${Math.round(v * 100)}`);

$('set').textContent = photoSet;
$('run').addEventListener('click', run);
if (params.get('auto') === '1') run();

async function run() {
  $('run').disabled = true;
  try {
    const { photos, skipped } = await (await fetch(`/api/list?set=${encodeURIComponent(photoSet)}`)).json();
    if (photos.length === 0) {
      $('status').textContent = `"${photoSet}" klasöründe fotoğraf yok. Düzen: ${photoSet}/kişi/ışık/dosya.jpg`;
      return;
    }
    $('status').textContent = 'Modeller yükleniyor…';
    await loadModels();

    const results = [];
    for (const [i, photo] of photos.entries()) {
      $('status').textContent = `Ölçülüyor: ${i + 1} / ${photos.length}`;
      results.push({ ...photo, ...(await measure(photo.url)) });
      await new Promise((r) => setTimeout(r)); // let the progress text repaint
    }
    const summary = summarize(results.filter((r) => r.ok));
    window.__experiment = { summary, results };
    render(summary, results, skipped);
    $('status').textContent = `${photos.length} fotoğraf ölçüldü.`;
  } catch (error) {
    $('status').textContent = `Hata: ${error.message}`;
    throw error;
  } finally {
    $('run').disabled = false;
  }
}

async function measure(url) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(await (await fetch(url)).blob());
  } catch {
    return { ok: false, reason: 'unreadable' };
  }
  const result = analyzePhoto(bitmap);
  bitmap.close();
  return result;
}

function show(id, children) {
  const section = $(id);
  section.replaceChildren(...children);
  section.hidden = false;
}

function table(head, rows) {
  const numeric = (cell) => typeof cell === 'object' && cell !== null && cell.num;
  const cellNode = (tag, cell) => {
    if (cell instanceof Node) return el(tag, {}, [cell]);
    if (numeric(cell)) return el(tag, { className: 'num', textContent: cell.text });
    return el(tag, { textContent: cell });
  };
  return el('div', { className: 'scroll' }, [
    el('table', {}, [
      el('thead', {}, [el('tr', {}, head.map((h) => cellNode('th', h)))]),
      el('tbody', {}, rows.map((row) => el('tr', {}, row.map((c) => cellNode('td', c))))),
    ]),
  ]);
}

const n = (text) => ({ num: true, text });

function render(summary, results, skipped) {
  renderVerdict(summary);
  if (summary.raw) {
    renderSummary(summary);
    renderPeople(summary);
  }
  renderExport(summary, results);
  renderProblems(results, skipped);
  if (showThumbs) renderThumbs(results);
}

// One CSV row per photo, so the measurements can be kept and re-analysed outside the browser.
function renderExport(summary, results) {
  const parts = ['skin', 'hair', 'iris'];
  const header = ['person', 'condition', 'file', 'status'];
  for (const arm of ['raw', 'cal']) for (const part of parts) for (const c of 'Lab') header.push(`${arm}_${part}_${c}`);
  header.push('paper_r', 'paper_g', 'paper_b');
  const lines = [header.join(',')];
  for (const r of results) {
    const cells = [r.person, r.condition, r.file, r.ok ? 'ok' : r.reason].map((v) => `"${v.replaceAll('"', '""')}"`);
    for (const arm of ['raw', 'cal']) {
      for (const part of parts) {
        const lab = r.ok ? r[arm][part] : null;
        cells.push(...(lab ? lab.map((v) => v.toFixed(3)) : ['', '', '']));
      }
    }
    cells.push(...(r.ok ? r.paper.map((v) => v.toFixed(5)) : ['', '', '']));
    lines.push(cells.join(','));
  }
  const link = (name, text, type, label) =>
    el('a', { download: name, href: URL.createObjectURL(new Blob([text], { type })), textContent: label });
  show('export', [
    el('p', {}, [
      link(`olcumler-${photoSet}.csv`, lines.join('\n'), 'text/csv', 'Ölçümleri indir (CSV)'),
      ' · ',
      link(`ozet-${photoSet}.json`, JSON.stringify(summary, null, 2), 'application/json', 'Özeti indir (JSON)'),
    ]),
  ]);
}

function renderVerdict(summary) {
  const { status, checks, calShare, rawShare } = summary.verdict;
  const [title, text] = VERDICTS[status];
  const children = [el('h2', { textContent: title }), el('div', { textContent: text })];
  if (checks) {
    const line = (ok, label) =>
      el('li', {}, [el('span', { className: ok ? 'yes' : 'no', textContent: ok ? '✓ ' : '✗ ' }), label]);
    children.push(
      el('ul', {}, [
        line(
          checks.enoughData,
          `Veri: ${summary.personsWithEnoughConditions} kişide en az ${CRITERIA.minConditions} ışık koşulu (gereken ${CRITERIA.minPersons})`,
        ),
        line(
          checks.stableSeason,
          `Kalibre ölçümde her ışıkta aynı mevsimi alma olasılığı ${pct(calShare)} (gereken en az ${pct(CRITERIA.minStable)})`,
        ),
        line(
          checks.reliableHue,
          `Cilt alt tonu güvenilirliği (ICC) ${num(summary.cal.icc.skinHue, 2)} (gereken en az ${CRITERIA.minIcc})`,
        ),
        line(
          checks.reliableLightness,
          `Cilt açıklığı güvenilirliği (ICC) ${num(summary.cal.icc.skinL, 2)} (gereken en az ${CRITERIA.minIcc})`,
        ),
        line(
          checks.gainOverRaw,
          `Kalibrasyonun kazancı: ${pct(rawShare)} → ${pct(calShare)} (gereken en az ${Math.round(CRITERIA.minGain * 100)} puan)`,
        ),
      ]),
    );
  }
  const box = el('div', { className: `verdict ${status}` }, children);
  show('verdict', [box]);
}

function renderSummary({ raw, cal, photos, eligiblePersons, conditions }) {
  const row = (label, pick, format) => [label, n(format(pick(raw))), n(format(pick(cal)))];
  const rows = [
    row('Aynı kişinin ışıklar arası cilt rengi farkı (ΔE, küçük olmalı)', (a) => a.withinDeltaE.skin, num),
    row('Farklı kişiler arası cilt rengi farkı (ΔE, büyük olmalı)', (a) => a.betweenDeltaE, num),
    row('Aynı kişinin ışıklar arası saç rengi farkı (ΔE)', (a) => a.withinDeltaE.hair, num),
    row('Aynı kişinin ışıklar arası göz rengi farkı (ΔE)', (a) => a.withinDeltaE.iris, num),
    row('Güvenilirlik (ICC): cilt açıklığı', (a) => a.icc.skinL, (v) => num(v, 2)),
    row('Güvenilirlik (ICC): cilt alt tonu', (a) => a.icc.skinHue, (v) => num(v, 2)),
    row('Güvenilirlik (ICC): cilt doygunluğu', (a) => a.icc.skinChroma, (v) => num(v, 2)),
    row('Güvenilirlik (ICC): saç açıklığı', (a) => a.icc.hairL, (v) => num(v, 2)),
    row('Her ışıkta aynı mevsimi alma olasılığı (3 fotoğrafın ortancası)', (a) => a.stability.median.season, pct),
    row('Her fotoğrafta aynı mevsimi alma olasılığı (tek fotoğraf)', (a) => a.stability.single.season, pct),
    row('Her ışıkta aynı alt sınıfı alma olasılığı, 8 sınıf (3 fotoğrafın ortancası)', (a) => a.stability.median.fine, pct),
    row('Her fotoğrafta aynı alt sınıfı alma olasılığı, 8 sınıf (tek fotoğraf)', (a) => a.stability.single.fine, pct),
  ];
  show('summary', [
    el('h2', { textContent: 'Özet' }),
    table(['Ölçüm', n('Kalibrasyonsuz'), n('Beyaz kâğıtla kalibre')], rows),
    el('p', {
      className: 'note',
      textContent:
        `${photos} fotoğraf, ${eligiblePersons} kişi, ışık koşulları: ${conditions.join(', ')}. ` +
        'Mevsim vekil bir kuraldır (cilt alt tonu × cilt açıklığı; alt sınıfta doygunluk da eklenir). Eşiğin gerçek ' +
        'bir uygulamada nereye düşeceği bilinmediği için, en düşük ve en yüksek kişi arasında her yere eşit olasılıkla ' +
        'düşebileceği varsayılır; kişinin kendi ölçümlerinin arasına düşerse sonuç değişir. ' +
        'Doğruluğu değil, aynı kişinin aynı sonucu alıp almadığını ölçer.',
    }),
  ]);
}

function renderPeople({ raw, cal, conditions }) {
  const rows = [];
  for (const [armName, arm] of [['Kalibrasyonsuz', raw], ['Kalibre', cal]]) {
    for (const person of arm.perPerson) {
      rows.push([
        person.person,
        armName,
        ...conditions.map((c) => {
          const axes = person.byCondition[c];
          return n(axes ? `${num(axes.value)} / ${num(axes.hue)}°` : '—');
        }),
        n(num(person.withinDeltaE)),
        el('span', {
          className: person.stableShare < CRITERIA.minStable ? 'changed' : '',
          textContent: pct(person.stableShare),
        }),
      ]);
    }
  }
  rows.sort((a, b) => a[0].localeCompare(b[0], 'tr'));
  show('people', [
    el('h2', { textContent: 'Kişi kişi' }),
    table(['Kişi', 'Ölçüm', ...conditions.map(n), n('Cilt ΔE'), 'Aynı mevsim'], rows),
    el('p', {
      className: 'note',
      textContent:
        'Her ışık koşulunda cilt açıklığı (L*) / alt ton açısı. "Aynı mevsim": kişinin bütün ışıklarda tek mevsim alma olasılığı.',
    }),
  ]);
}

function renderProblems(results, skipped) {
  const failed = results.filter((r) => !r.ok);
  if (failed.length === 0 && skipped.length === 0) return;
  const items = [
    ...failed.map((r) => `${r.person}/${r.condition}/${r.file}: ${REASONS[r.reason]}`),
    ...skipped.map((path) => `${path}: desteklenmeyen dosya türü (JPEG ya da PNG olmalı)`),
  ];
  show('problems', [
    el('h2', { textContent: `Ölçülemeyen dosyalar (${items.length})` }),
    el('ul', {}, items.map((text) => el('li', { textContent: text }))),
  ]);
}

function renderThumbs(results) {
  const figures = results.map((r) => {
    const caption = `${r.person} · ${r.condition}${r.ok ? '' : ` · ${REASONS[r.reason]}`}`;
    const children = r.canvas ? [thumbnail(r), el('figcaption', { textContent: caption })] : [el('figcaption', { textContent: caption })];
    return el('figure', { className: r.ok ? '' : 'failed' }, children);
  });
  show('thumbs', [
    el('h2', { textContent: 'Denetim' }),
    el('p', {
      className: 'note',
      textContent: 'Yeşil: ciltten okunan noktalar. Sarı: kâğıt olarak alınan bölge. Sarı kare kâğıdın üstünde değilse o fotoğrafı yeniden çek.',
    }),
    el('div', { className: 'grid' }, figures),
  ]);
}

function thumbnail({ canvas, overlay }) {
  const scale = 300 / canvas.width;
  const thumb = el('canvas', { width: 300, height: Math.round(canvas.height * scale) });
  const ctx = thumb.getContext('2d');
  ctx.drawImage(canvas, 0, 0, thumb.width, thumb.height);
  if (!overlay) return thumb;
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#35d06a';
  for (const spot of overlay.skinSpots) {
    ctx.beginPath();
    ctx.arc(spot.x * scale, spot.y * scale, overlay.skinRadius * scale, 0, 2 * Math.PI);
    ctx.stroke();
  }
  ctx.strokeStyle = '#ffd21f';
  ctx.setLineDash([4, 3]);
  const z = overlay.zone;
  ctx.strokeRect(z.x0 * scale, z.y0 * scale, (z.x1 - z.x0) * scale, (z.y1 - z.y0) * scale);
  ctx.setLineDash([]);
  if (overlay.paperRect) {
    const p = overlay.paperRect;
    ctx.strokeRect(p.x * scale, p.y * scale, p.size * scale, p.size * scale);
  }
  return thumb;
}
