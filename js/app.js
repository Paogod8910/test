/* =============================================================================
 * เทมเพลต Webmap ปะการังฟอกขาว — ตรรกะหน้าจอ
 * อ่านข้อมูลจาก window.CORAL_DATA (ดู data/demo-data.js และ README.md)
 * ============================================================================= */
(function () {
  'use strict';

  const D = window.CORAL_DATA;
  if (!D || !window.L) {
    document.body.insertAdjacentHTML('afterbegin',
      '<p style="padding:16px;background:#fde8e8">โหลดข้อมูลหรือไลบรารีแผนที่ไม่สำเร็จ ตรวจสอบไฟล์ data/demo-data.js และการเชื่อมต่ออินเทอร์เน็ต</p>');
    return;
  }

  // ---------------------------------------------------------------------------
  // ค่าคงที่และตัวช่วย
  // ---------------------------------------------------------------------------
  const WEEKS = D.meta.weeks;
  const NW = WEEKS.length;
  const CUR = D.meta.currentWeekIndex;
  const regionById = {};
  D.regions.forEach((r, i) => { regionById[r.id] = Object.assign({}, r, { colorVar: '--c' + (i + 1) }); });

  const state = { week: CUR, region: 'ALL', selected: null, timer: null, showChartTable: false };

  const nf0 = new Intl.NumberFormat('th-TH', { maximumFractionDigits: 0 });
  const nf1 = new Intl.NumberFormat('th-TH', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const f0 = v => nf0.format(v);
  const f1 = v => nf1.format(v);
  const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const thDate = (iso, opts) => new Date(iso + 'T00:00:00')
    .toLocaleDateString('th-TH', opts || { day: 'numeric', month: 'short', year: 'numeric' });
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sum = (arr, f) => arr.reduce((a, x) => a + f(x), 0);
  const $ = id => document.getElementById(id);

  // ระดับเตือนภัยความร้อน (ตามนิยาม NOAA Coral Reef Watch BAA)
  const ALERT = [
    { level: 0, key: 'none', label: 'ปกติ', short: 'ปกติ', icon: '✓', color: '--s-good' },
    { level: 1, key: 'watch', label: 'เฝ้าระวัง', short: 'เฝ้าระวัง', icon: '!', color: '--s-warn', darkInk: true },
    { level: 2, key: 'warning', label: 'เตือนภัย', short: 'เตือนภัย', icon: '!', color: '--s-serious', darkInk: true },
    { level: 3, key: 'alert1', label: 'เตือนภัยระดับ 1', short: 'ระดับ 1', icon: '1', color: '--s-critical' },
    { level: 4, key: 'alert2', label: 'เตือนภัยระดับ 2', short: 'ระดับ 2', icon: '2', color: '--s-severe' },
    { level: 5, key: 'alert3', label: 'เตือนภัยระดับ 3 ขึ้นไป', short: 'ระดับ 3+', icon: '3', color: '--s-extreme' }
  ];
  function alertOf(hs, dhw) {
    if (hs <= 0) return ALERT[0];
    if (hs < 1) return ALERT[1];
    if (dhw < 4) return ALERT[2];
    if (dhw < 8) return ALERT[3];
    if (dhw < 12) return ALERT[4];
    return ALERT[5];
  }

  // ระดับการฟอกขาวจากผลสำรวจภาคสนาม (% โคโลนีที่ฟอกขาว)
  const BLEACH = [
    { key: 'b0', min: 0, label: 'น้อย (<10%)', short: 'น้อย', icon: '✓', color: '--s-good' },
    { key: 'b1', min: 10, label: 'ปานกลาง (10–29%)', short: 'ปานกลาง', icon: '!', color: '--s-warn', darkInk: true },
    { key: 'b2', min: 30, label: 'รุนแรง (30–49%)', short: 'รุนแรง', icon: '!', color: '--s-serious', darkInk: true },
    { key: 'b3', min: 50, label: 'รุนแรงมาก (≥50%)', short: 'รุนแรงมาก', icon: '▲', color: '--s-critical' }
  ];
  const NODATA = { key: 'na', label: 'ไม่มีผลสำรวจ', short: 'ไม่มีข้อมูล', icon: '?', color: '--s-none' };
  function bleachClass(pct) {
    if (pct == null) return NODATA;
    for (let i = BLEACH.length - 1; i >= 0; i--) if (pct >= BLEACH[i].min) return BLEACH[i];
    return BLEACH[0];
  }

  // กฎข้อเสนอแนะ — ปรับเกณฑ์ให้ตรงกับมาตรการของหน่วยงานได้ที่นี่
  const ACTIONS = {
    close: { prio: 1, text: 'เสนอปิดแหล่งดำน้ำชั่วคราว', detail: 'ฟอกขาว ≥50% ในพื้นที่ที่มีนักท่องเที่ยวมาก ลดแรงกดดันเพื่อให้ปะการังฟื้นตัว' },
    restrict: { prio: 2, text: 'จำกัดกิจกรรม + สำรวจเร่งด่วน', detail: 'งดให้อาหารปลา งดสัมผัส/ยืนบนปะการัง จำกัดจำนวนเรือและนักดำน้ำ สำรวจซ้ำภายใน 2 สัปดาห์' },
    recover: { prio: 2, text: 'ประเมินอัตราตายและวางแผนฟื้นฟู', detail: 'อุณหภูมิเริ่มลดลงแต่พบปะการังตาย ≥10% ควรจัดลำดับพื้นที่ฟื้นฟูและงบประมาณ' },
    watch: { prio: 3, text: 'เฝ้าระวัง สำรวจทุก 2 สัปดาห์', detail: 'ติดตามข้อมูลดาวเทียมรายสัปดาห์และเตรียมทีมสำรวจภาคสนาม' },
    normal: { prio: 0, text: 'ติดตามตามรอบปกติ', detail: 'สำรวจสถานภาพตามรอบประจำปี' }
  };
  function actionFor(site, st) {
    const b = st.bleach == null ? 0 : st.bleach;
    if (b >= 50 && site.visitorsPerYear >= 50000) return Object.assign({ key: 'close' }, ACTIONS.close);
    if (st.alert.level >= 3 || b >= 30) return Object.assign({ key: 'restrict' }, ACTIONS.restrict);
    if ((st.mortality || 0) >= 10) return Object.assign({ key: 'recover' }, ACTIONS.recover);
    if (st.alert.level >= 1 || b >= 10) return Object.assign({ key: 'watch' }, ACTIONS.watch);
    return Object.assign({ key: 'normal' }, ACTIONS.normal);
  }

  function siteState(site, w) {
    const s = site.series[w];
    const sw = Math.max(0, Math.min(w, CUR) - (site.surveyLagWeeks || 0));
    const sv = site.series[sw];
    const st = {
      week: w, sst: s.sst, hs: s.hs, dhw: s.dhw, anomaly: s.sst - site.mmm, forecast: w > CUR,
      alert: alertOf(s.hs, s.dhw),
      surveyDate: sv.date, bleach: sv.bleach, mortality: sv.mortality, liveCover: sv.liveCover
    };
    st.bleachCls = bleachClass(st.bleach);
    st.action = actionFor(site, st);
    st.score = st.alert.level * 12 + (st.bleach || 0) * 0.6 + (st.mortality || 0) * 0.5 +
      Math.min(site.visitorsPerYear / 20000, 15) + st.dhw * 1.5;
    return st;
  }

  const activeSites = () => D.sites.filter(s => state.region === 'ALL' || s.region === state.region);
  const scopeName = () => state.region === 'ALL' ? 'ทั้งประเทศ' : regionById[state.region].name;

  function summarize(w) {
    const rows = activeSites().map(site => ({ site, st: siteState(site, w) }));
    let maxAlert = ALERT[0];
    rows.forEach(r => { if (r.st.alert.level > maxAlert.level) maxAlert = r.st.alert; });
    const top = rows.reduce((a, r) => (!a || r.st.dhw > a.st.dhw ? r : a), null);
    const atRisk = rows.filter(r => r.st.alert.level >= 3 || r.st.bleach >= 30);
    const affected = rows.filter(r => r.st.bleach >= 30);
    return {
      w, rows, maxAlert, top, atRisk, affected,
      atMax: rows.filter(r => r.st.alert.level === maxAlert.level),
      severe: rows.filter(r => r.st.bleach >= 50),
      alert1: rows.filter(r => r.st.alert.level >= 3),
      closures: rows.filter(r => r.st.action.key === 'close'),
      affectedRai: sum(affected, r => r.site.reefAreaRai),
      totalRai: sum(rows, r => r.site.reefAreaRai),
      valueAtRisk: sum(atRisk, r => r.site.tourismValueMB),
      totalValue: sum(rows, r => r.site.tourismValueMB)
    };
  }

  function chip(cls, text, lg) {
    return '<span class="chip' + (lg ? ' lg' : '') + '"><span class="dot' + (cls.darkInk ? ' dark-ink' : '') +
      '" style="background:var(' + cls.color + ')" aria-hidden="true">' + cls.icon + '</span>' +
      esc(text == null ? cls.label : text) + '</span>';
  }
  function names(rows, n) {
    n = n || 3;
    const list = rows.slice(0, n).map(r => r.site.name).join(', ');
    return esc(list) + (rows.length > n ? ' และอีก ' + (rows.length - n) + ' แห่ง' : '');
  }
  function deltaHtml(v, fmt, unit) {
    if (v == null || Math.abs(v) < 1e-9) return '<span class="delta">ไม่เปลี่ยนแปลง</span> จากสัปดาห์ก่อน';
    const cls = v > 0 ? 'bad' : 'good'; // ทุกตัวชี้วัดในแถบนี้: ค่าเพิ่ม = แย่ลง
    return '<span class="delta ' + cls + '">' + (v > 0 ? '+' : '−') + fmt(Math.abs(v)) + (unit || '') + '</span> จากสัปดาห์ก่อน';
  }

  // อนุกรม DHW สูงสุดรายภูมิภาค (สำหรับกราฟ)
  const REGION_SERIES = {};
  D.regions.forEach(r => {
    const ss = D.sites.filter(s => s.region === r.id);
    REGION_SERIES[r.id] = WEEKS.map((_, k) => Math.max.apply(null, ss.map(s => s.series[k].dhw)));
  });

  // ---------------------------------------------------------------------------
  // ส่วนหัว ตัวกรอง สรุป และ KPI
  // ---------------------------------------------------------------------------
  function initHeader() {
    $('appTitle').textContent = D.meta.title;
    $('appSubtitle').textContent = D.meta.subtitle;
    $('dataAsOf').textContent = thDate(WEEKS[CUR]);
    $('demoBadge').hidden = !D.meta.isDemo;

    const seg = $('regionFilter');
    const opts = [{ id: 'ALL', name: 'ทั้งประเทศ' }].concat(D.regions);
    seg.innerHTML = opts.map(o => {
      const key = o.id === 'ALL' ? '' : '<span class="key" style="background:var(' + regionById[o.id].colorVar + ')"></span>';
      return '<button type="button" role="radio" data-id="' + o.id + '" aria-checked="' + (o.id === state.region) + '">' + key + esc(o.name) + '</button>';
    }).join('');
    seg.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      state.region = b.dataset.id;
      seg.querySelectorAll('button').forEach(x => x.setAttribute('aria-checked', String(x === b)));
      fitScope();
      updateAll();
    });

    const slider = $('weekSlider');
    slider.max = NW - 1;
    slider.addEventListener('input', () => { state.week = +slider.value; updateAll(); });
    $('btnPlay').addEventListener('click', togglePlay);
    $('btnPrint').addEventListener('click', () => { map.invalidateSize(); window.print(); });
    $('btnTheme').addEventListener('click', () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));
    $('btnChartTable').addEventListener('click', () => {
      state.showChartTable = !state.showChartTable;
      $('btnChartTable').setAttribute('aria-expanded', String(state.showChartTable));
      $('btnChartTable').textContent = state.showChartTable ? 'ซ่อนตาราง' : 'ดูเป็นตาราง';
      $('dhwTable').hidden = !state.showChartTable;
      renderChartTable();
    });

    $('sources').innerHTML = D.meta.sources.map(s =>
      '<li><strong>' + (s.url ? '<a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.name) + '</a>' : esc(s.name)) +
      '</strong> — ' + esc(s.detail) + '</li>').join('');
  }

  function togglePlay() {
    const btn = $('btnPlay');
    if (state.timer) {
      clearInterval(state.timer); state.timer = null;
      btn.textContent = '▶'; btn.setAttribute('aria-label', 'เล่นภาพเคลื่อนไหวตามเวลา');
      return;
    }
    if (state.week >= NW - 1) state.week = 0;
    btn.textContent = '❚❚'; btn.setAttribute('aria-label', 'หยุดภาพเคลื่อนไหว');
    updateAll();
    state.timer = setInterval(() => {
      if (state.week >= NW - 1) { togglePlay(); return; }
      state.week++;
      updateAll();
    }, 900);
  }

  function renderHeadline(S, F) {
    const w = S.w;
    let line2 = '';
    if (S.top) {
      line2 = 'ความร้อนสะสมสูงสุดที่ ' + esc(S.top.site.name) + ' (จ.' + esc(S.top.site.province) + ') DHW ' + f1(S.top.st.dhw) + ' °C-สัปดาห์';
      if (F.w > w && F.top) {
        const now = S.top.st.dhw, next = F.top.st.dhw;
        const trend = next > now + 0.5 ? 'มีแนวโน้มเพิ่มขึ้นเป็น' : next < now - 0.5 ? 'มีแนวโน้มลดลงเหลือ' : 'ทรงตัวที่ประมาณ';
        line2 += ' · อีก ' + (F.w - w) + ' สัปดาห์ค่าสูงสุดในพื้นที่' + trend + ' ' + f1(next);
      }
    }
    if (w > CUR) line2 += ' · <strong>ค่าความร้อนเป็นค่าคาดการณ์</strong> ผลสำรวจภาคสนามเป็นข้อมูลล่าสุด ณ ' + thDate(WEEKS[CUR]);
    $('headline').innerHTML =
      '<div class="level">' + chip(S.maxAlert, 'สูงสุด: ' + S.maxAlert.label, true) + '</div>' +
      '<div><p><strong>' + esc(scopeName()) + ' · สัปดาห์ที่เริ่ม ' + thDate(WEEKS[w]) + '</strong> — แนวปะการังอยู่ในระดับเตือนภัย 1 ขึ้นไป <strong>' +
      S.alert1.length + '</strong> จาก ' + S.rows.length + ' แห่ง, ฟอกขาวรุนแรงมาก (≥50%) <strong>' + S.severe.length +
      '</strong> แห่ง, พื้นที่แนวปะการังได้รับผลกระทบ <strong>' + f0(S.affectedRai) + '</strong> ไร่</p><p>' + line2 + '</p></div>';
  }

  function renderKpis(S, P) {
    const pct = (a, b) => (b ? Math.round(a / b * 100) : 0);
    const tiles = [
      {
        label: 'ระดับเตือนภัยสูงสุด',
        value: chip(S.maxAlert, S.maxAlert.label, true),
        foot: S.atMax.length + ' แห่ง: ' + names(S.atMax, 2)
      },
      {
        label: 'ความร้อนสะสมสูงสุด (DHW)',
        value: f1(S.top ? S.top.st.dhw : 0) + '<small>°C-สัปดาห์</small>',
        foot: (P && S.top && P.top ? deltaHtml(S.top.st.dhw - P.top.st.dhw, f1) : '–') + (S.top ? ' · ' + esc(S.top.site.name) : '')
      },
      {
        label: 'แหล่งที่ฟอกขาวรุนแรงมาก (≥50%)',
        value: S.severe.length + '<small>/ ' + S.rows.length + ' แห่ง</small>',
        foot: P ? deltaHtml(S.severe.length - P.severe.length, f0, ' แห่ง') : '–'
      },
      {
        label: 'พื้นที่แนวปะการังได้รับผลกระทบ',
        value: f0(S.affectedRai) + '<small>ไร่</small>',
        foot: pct(S.affectedRai, S.totalRai) + '% ของพื้นที่ติดตาม (ฟอกขาว ≥30%)'
      },
      {
        label: 'เสนอปิดแหล่งดำน้ำชั่วคราว',
        value: S.closures.length + '<small>แห่ง</small>',
        foot: S.closures.length ? names(S.closures, 2) : 'ยังไม่มีพื้นที่เข้าเกณฑ์'
      },
      {
        label: 'มูลค่าท่องเที่ยวในพื้นที่เสี่ยง',
        value: f0(S.valueAtRisk) + '<small>ล้านบาท/ปี</small>',
        foot: S.atRisk.length + ' แห่ง · ' + pct(S.valueAtRisk, S.totalValue) + '% ของมูลค่ารวมในพื้นที่'
      }
    ];
    $('kpis').innerHTML = tiles.map(t =>
      '<div class="kpi"><div class="label">' + t.label + '</div><div class="value">' + t.value +
      '</div><div class="kpi-foot" title="' + esc(t.foot.replace(/<[^>]+>/g, '')) + '">' + t.foot + '</div></div>').join('');
  }

  // ---------------------------------------------------------------------------
  // ประเด็นที่ต้องตัดสินใจ (สร้างจากกฎ)
  // ---------------------------------------------------------------------------
  const PRIO = { 1: 'ด่วนมาก', 2: 'ด่วน', 3: 'ติดตาม', 0: 'ปกติ' };
  function renderDecisions(S, F) {
    const items = [];
    if (S.closures.length) {
      const ag = Array.from(new Set(S.closures.map(r => r.site.agency))).join(', ');
      items.push({ p: 1, what: 'เสนอปิดแหล่งดำน้ำ/ดูปะการังชั่วคราว ' + S.closures.length + ' แห่ง',
        detail: names(S.closures, 4) + ' · ผู้รับผิดชอบ: ' + esc(ag) });
    }
    const restrict = S.rows.filter(r => r.st.action.key === 'restrict');
    if (restrict.length) {
      items.push({ p: 2, what: 'ออกมาตรการลดผลกระทบ ' + restrict.length + ' แห่ง',
        detail: 'งดให้อาหารปลา งดสัมผัสปะการัง จำกัดเรือและนักดำน้ำ — ' + names(restrict, 3) });
    }
    if (F.w > S.w) {
      const newAlerts = F.rows.filter((r, i) => r.st.alert.level >= 3 && S.rows[i].st.alert.level < 3);
      if (newAlerts.length) {
        items.push({ p: 2, what: 'เตรียมทีมสำรวจและงบประมาณฉุกเฉิน',
          detail: 'อีก ' + (F.w - S.w) + ' สัปดาห์ คาดว่าจะเข้าสู่ระดับเตือนภัย 1 ขึ้นไปเพิ่ม ' + newAlerts.length + ' แห่ง: ' + names(newAlerts, 3) });
      }
    }
    const stById = {};
    S.rows.forEach(r => { stById[r.site.id] = r.st; });
    const nur = D.nurseries.filter(n => stById[n.siteId] && (stById[n.siteId].alert.level >= 3 || stById[n.siteId].bleach >= 30));
    if (nur.length) {
      items.push({ p: 2, what: 'ป้องกันแปลงอนุบาลปะการัง ' + nur.length + ' แปลง',
        detail: 'บังแสง/ย้ายกิ่งพันธุ์ลงที่ลึก · กิ่งพันธุ์รวม ' + f0(sum(nur, n => n.fragments)) + ' กิ่ง' });
    }
    const mort = S.rows.filter(r => r.st.mortality >= 10);
    if (mort.length) {
      items.push({ p: 3, what: 'วางแผนฟื้นฟูหลังเหตุการณ์ ' + mort.length + ' แห่ง',
        detail: 'พบปะการังตาย ≥10%: ' + names(mort, 3) + ' · ประเมินงบฟื้นฟูและติดตามการฟื้นตัว' });
    }
    const provs = Array.from(new Set(S.rows.filter(r => r.st.alert.level >= 1 || r.st.bleach >= 10).map(r => r.site.province)));
    if (provs.length) {
      items.push({ p: 3, what: 'สื่อสารสถานการณ์กับผู้ประกอบการและชุมชน ' + provs.length + ' จังหวัด', detail: esc(provs.join(' ')) });
    }
    if (!items.length) items.push({ p: 0, what: 'ยังไม่มีประเด็นเร่งด่วน', detail: 'ติดตามข้อมูลดาวเทียมรายสัปดาห์และสำรวจตามรอบปกติ' });

    $('decisionScope').textContent = scopeName();
    $('decisions').innerHTML = items.map(it =>
      '<li><span class="prio p' + it.p + '">' + PRIO[it.p] + '</span><div><div class="what">' + it.what +
      '</div><div class="detail">' + it.detail + '</div></div></li>').join('');
  }

  // ---------------------------------------------------------------------------
  // แถบสถานะ (segmented bar)
  // ---------------------------------------------------------------------------
  function renderStatusBar(S) {
    const classes = BLEACH.concat([NODATA]);
    const total = S.rows.length;
    const counts = classes.map(c => S.rows.filter(r => r.st.bleachCls.key === c.key).length);
    $('statusBar').innerHTML = classes.map((c, i) => {
      if (!counts[i]) return '';
      const share = counts[i] / total;
      const tip = c.label + ': ' + counts[i] + ' แห่ง (' + Math.round(share * 100) + '%)';
      return '<div class="part' + (c.darkInk ? ' dark-ink' : '') + '" tabindex="0" title="' + esc(tip) + '" aria-label="' + esc(tip) +
        '" style="flex:' + counts[i] + ' 1 0;background:var(' + c.color + ')">' + (share >= 0.07 ? counts[i] : '') + '</div>';
    }).join('');
    $('statusBar').setAttribute('aria-label', classes.map((c, i) => c.label + ' ' + counts[i] + ' แห่ง').join(', '));
    $('statusCount').textContent = total + ' แห่ง · ผลสำรวจล่าสุด';
    $('statusLegend').innerHTML = classes.filter((c, i) => c !== NODATA || counts[i])
      .map(c => '<li><span class="sw" style="background:var(' + c.color + ')"></span>' + esc(c.label) + '</li>').join('');
  }

  // ---------------------------------------------------------------------------
  // กราฟ DHW รายภูมิภาค (SVG + crosshair tooltip)
  // ---------------------------------------------------------------------------
  function renderChartLegend() {
    $('chartLegend').innerHTML = D.regions.map(r =>
      '<li class="' + (state.region !== 'ALL' && state.region !== r.id ? 'dim' : '') + '"><span class="ln" style="background:var(' +
      regionById[r.id].colorVar + ')"></span>' + esc(r.name) + '</li>').join('') +
      '<li><span class="ln" style="background:repeating-linear-gradient(90deg,var(--text-2) 0 4px,transparent 4px 7px)"></span>คาดการณ์</li>';
  }

  function renderChart() {
    renderChartLegend();
    const el = $('dhwChart');
    const Wd = el.clientWidth || 400, Ht = el.clientHeight || 210;
    const m = { l: 26, r: 46, t: 16, b: 22 };
    const iw = Wd - m.l - m.r, ih = Ht - m.t - m.b;
    let maxV = 0;
    D.regions.forEach(r => { maxV = Math.max(maxV, Math.max.apply(null, REGION_SERIES[r.id])); });
    const yMax = Math.max(12, Math.ceil(maxV / 4) * 4);
    const x = k => m.l + (k / (NW - 1)) * iw;
    const y = v => m.t + ih - (v / yMax) * ih;
    const dimmed = id => state.region !== 'ALL' && state.region !== id;
    let s = '';

    s += '<rect x="' + x(CUR) + '" y="' + m.t + '" width="' + (x(NW - 1) - x(CUR)) + '" height="' + ih + '" style="fill:var(--forecast-wash)"/>';
    s += '<text x="' + (x(CUR) + 4) + '" y="' + (m.t + 11) + '">คาดการณ์</text>';
    for (let v = 0; v <= yMax; v += 4) {
      const strong = v === 0 || v === 4 || v === 8;
      s += '<line x1="' + m.l + '" x2="' + (m.l + iw) + '" y1="' + y(v) + '" y2="' + y(v) + '" style="stroke:var(' + (strong ? '--axis' : '--grid') + ');stroke-width:1"/>';
      s += '<text class="tick" x="' + (m.l - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + v + '</text>';
      if (v === 4 || v === 8) s += '<text x="' + (m.l + iw + 5) + '" y="' + (y(v) + 4) + '">' + (v === 4 ? 'ระดับ 1' : 'ระดับ 2') + '</text>';
    }
    WEEKS.forEach((d, k) => {
      if (+d.slice(8, 10) <= 7) s += '<text x="' + x(k) + '" y="' + (Ht - 5) + '" text-anchor="middle">' + thDate(d, { month: 'short' }) + '</text>';
    });

    D.regions.forEach(r => {
      const vals = REGION_SERIES[r.id];
      const pt = k => x(k).toFixed(1) + ',' + y(vals[k]).toFixed(1);
      const obs = [], fc = [];
      for (let k = 0; k <= CUR; k++) obs.push(pt(k));
      for (let k = CUR; k < NW; k++) fc.push(pt(k));
      const st = 'fill:none;stroke:var(' + regionById[r.id].colorVar + ');stroke-width:2;stroke-linejoin:round;stroke-linecap:round;opacity:' + (dimmed(r.id) ? 0.18 : 1);
      s += '<polyline points="' + obs.join(' ') + '" style="' + st + '"/>';
      s += '<polyline points="' + fc.join(' ') + '" style="' + st + ';stroke-dasharray:4 4"/>';
    });

    const sw = state.week;
    s += '<line x1="' + x(sw) + '" x2="' + x(sw) + '" y1="' + m.t + '" y2="' + (m.t + ih) + '" style="stroke:var(--text-2);stroke-width:1"/>';
    D.regions.forEach(r => {
      if (dimmed(r.id)) return;
      s += '<circle cx="' + x(sw) + '" cy="' + y(REGION_SERIES[r.id][sw]) + '" r="4" style="fill:var(' + regionById[r.id].colorVar + ');stroke:var(--surface);stroke-width:2"/>';
    });
    s += '<line id="hvLine" y1="' + m.t + '" y2="' + (m.t + ih) + '" style="stroke:var(--axis);stroke-width:1;visibility:hidden"/>';
    s += '<g id="hvDots"></g>';
    s += '<rect id="hvHit" x="' + m.l + '" y="0" width="' + iw + '" height="' + (m.t + ih) + '" style="fill:transparent;cursor:crosshair"/>';

    const latest = D.regions.map(r => r.name + ' ' + f1(REGION_SERIES[r.id][sw])).join(', ');
    el.innerHTML = '<svg viewBox="0 0 ' + Wd + ' ' + Ht + '" role="img" aria-label="DHW สูงสุดรายภูมิภาค สัปดาห์ ' +
      esc(thDate(WEEKS[sw])) + ': ' + esc(latest) + '">' + s + '</svg>';

    const svg = el.querySelector('svg'), hit = $('hvHit'), hv = $('hvLine'), dots = $('hvDots'), tip = $('chartTip');
    const kAt = e => {
      const rect = svg.getBoundingClientRect();
      const px = (e.clientX - rect.left) * (Wd / rect.width);
      return Math.max(0, Math.min(NW - 1, Math.round((px - m.l) / iw * (NW - 1))));
    };
    hit.addEventListener('pointermove', e => {
      const k = kAt(e);
      hv.setAttribute('x1', x(k)); hv.setAttribute('x2', x(k)); hv.style.visibility = 'visible';
      dots.innerHTML = D.regions.filter(r => !dimmed(r.id)).map(r =>
        '<circle cx="' + x(k) + '" cy="' + y(REGION_SERIES[r.id][k]) + '" r="4" style="fill:var(' + regionById[r.id].colorVar + ');stroke:var(--surface);stroke-width:2"/>').join('');
      const rows = D.regions.map(r => ({ r, v: REGION_SERIES[r.id][k] })).sort((a, b) => b.v - a.v);
      tip.innerHTML = '<div class="t-h">' + thDate(WEEKS[k]) + (k > CUR ? ' · คาดการณ์' : '') + '</div>' +
        rows.map(o => '<div class="t-row"><span><span class="ln" style="display:inline-block;width:12px;height:2px;background:var(' +
          regionById[o.r.id].colorVar + ')"></span>' + esc(o.r.name) + '</span><b>' + f1(o.v) + '</b></div>').join('');
      tip.hidden = false;
      const tw = tip.offsetWidth, th = tip.offsetHeight;
      let tx = e.clientX + 14, ty = e.clientY - th - 10;
      if (tx + tw > window.innerWidth - 8) tx = e.clientX - tw - 14;
      if (ty < 8) ty = e.clientY + 14;
      tip.style.left = tx + 'px'; tip.style.top = ty + 'px';
    });
    hit.addEventListener('pointerleave', () => { hv.style.visibility = 'hidden'; dots.innerHTML = ''; tip.hidden = true; });
    hit.addEventListener('click', e => { state.week = kAt(e); updateAll(); });
  }

  function renderChartTable() {
    if (!state.showChartTable) return;
    $('dhwTable').innerHTML = '<table><thead><tr><th>สัปดาห์</th>' +
      D.regions.map(r => '<th class="num">' + esc(r.name) + '</th>').join('') + '</tr></thead><tbody>' +
      WEEKS.map((d, k) => '<tr class="' + (k > CUR ? 'fc' : '') + '"><td>' + thDate(d, { day: 'numeric', month: 'short' }) + (k > CUR ? ' (คาดการณ์)' : '') + '</td>' +
        D.regions.map(r => '<td class="num">' + f1(REGION_SERIES[r.id][k]) + '</td>').join('') + '</tr>').join('') +
      '</tbody></table>';
  }

  // ---------------------------------------------------------------------------
  // ตารางจัดลำดับความสำคัญ
  // ---------------------------------------------------------------------------
  function renderTable(S) {
    const rows = S.rows.slice().sort((a, b) => b.st.score - a.st.score).slice(0, 8);
    document.querySelector('#priorityTable tbody').innerHTML = rows.map(r =>
      '<tr tabindex="0" data-id="' + r.site.id + '"><td><div class="site-name">' + esc(r.site.name) + '</div><div class="site-sub">จ.' +
      esc(r.site.province) + '</div></td><td>' + chip(r.st.alert, r.st.alert.short) + '</td><td class="num">' + f1(r.st.dhw) +
      '</td><td class="num">' + (r.st.bleach == null ? '–' : r.st.bleach + '%') + '</td><td class="action">' + esc(r.st.action.text) + '</td></tr>').join('');
  }

  // ---------------------------------------------------------------------------
  // แผนที่
  // ---------------------------------------------------------------------------
  let map, layerCtl, baseLayers, currentBase;
  const siteMarkers = {}, halos = {};
  let siteLayer, heatLayer, closureLayer, nurseryLayer, parkLayer, noaaLayer;

  const siteSize = site => Math.round(Math.max(14, Math.min(28, 12 + Math.sqrt(site.reefAreaRai) / 9)));
  function heatColor(dhw) {
    if (dhw < 1) return null;
    if (dhw < 4) return css('--h1');
    if (dhw < 8) return css('--h2');
    if (dhw < 12) return css('--h3');
    return css('--h4');
  }
  function siteIcon(site, st) {
    const c = st.bleachCls, s = siteSize(site);
    return L.divIcon({
      className: 'site-icon', iconSize: [s, s],
      html: '<div class="site-mk' + (c.darkInk ? ' dark-ink' : '') + (state.selected === site.id ? ' sel' : '') +
        '" style="width:' + s + 'px;height:' + s + 'px;background:var(' + c.color + ')">' + (s >= 16 ? c.icon : '') + '</div>'
    });
  }
  function tooltipHtml(site, st) {
    return '<strong>' + esc(site.name) + '</strong><br>ฟอกขาว ' + (st.bleach == null ? '–' : st.bleach + '%') +
      ' · DHW ' + f1(st.dhw) + ' · ' + esc(st.alert.label);
  }

  function sparkHtml(site) {
    const Wd = 272, Ht = 70, m = { l: 18, r: 6, t: 6, b: 16 };
    const iw = Wd - m.l - m.r, ih = Ht - m.t - m.b;
    const vals = site.series.map(s => s.dhw);
    const yMax = Math.max(12, Math.ceil(Math.max.apply(null, vals) / 4) * 4);
    const x = k => m.l + k / (NW - 1) * iw;
    const y = v => m.t + ih - v / yMax * ih;
    let s = '';
    [0, 4, 8].forEach(v => {
      s += '<line x1="' + m.l + '" x2="' + (m.l + iw) + '" y1="' + y(v) + '" y2="' + y(v) + '" style="stroke:var(' + (v ? '--grid' : '--axis') + ')"/>';
      s += '<text x="' + (m.l - 4) + '" y="' + (y(v) + 3) + '" text-anchor="end">' + v + '</text>';
    });
    const obs = [], fc = [];
    for (let k = 0; k <= CUR; k++) obs.push(x(k).toFixed(1) + ',' + y(vals[k]).toFixed(1));
    for (let k = CUR; k < NW; k++) fc.push(x(k).toFixed(1) + ',' + y(vals[k]).toFixed(1));
    const ln = 'fill:none;stroke:var(--accent);stroke-width:2;stroke-linejoin:round;stroke-linecap:round';
    s += '<polyline points="' + obs.join(' ') + '" style="' + ln + '"/>';
    s += '<polyline points="' + fc.join(' ') + '" style="' + ln + ';stroke-dasharray:4 4"/>';
    const w = state.week;
    s += '<circle cx="' + x(w) + '" cy="' + y(vals[w]) + '" r="4" style="fill:var(--accent);stroke:var(--surface);stroke-width:2"/>';
    s += '<text x="' + m.l + '" y="' + (Ht - 3) + '">' + thDate(WEEKS[0], { day: 'numeric', month: 'short' }) + '</text>';
    s += '<text x="' + (m.l + iw) + '" y="' + (Ht - 3) + '" text-anchor="end">' + thDate(WEEKS[NW - 1], { day: 'numeric', month: 'short' }) + '</text>';
    return '<svg class="spark" viewBox="0 0 ' + Wd + ' ' + Ht + '" width="100%" height="' + Ht + '" role="img" aria-label="DHW รายสัปดาห์ของ ' + esc(site.name) + '">' + s + '</svg>';
  }

  function popupHtml(site) {
    const st = siteState(site, state.week);
    const nCount = D.nurseries.filter(n => n.siteId === site.id).length;
    const item = (k, v) => '<div><dt>' + k + '</dt><dd>' + v + '</dd></div>';
    const anomaly = (st.anomaly >= 0 ? '+' : '−') + f1(Math.abs(st.anomaly));
    return '<div class="pop">' +
      '<h3>' + esc(site.name) + '</h3>' +
      '<div class="meta">จ.' + esc(site.province) + ' · ' + esc(regionById[site.region].name) + '<br>' +
      esc(site.park || 'นอกเขตอุทยาน') + ' · ' + esc(site.agency) + '</div>' +
      '<div class="chips">' + chip(st.alert) + chip(st.bleachCls, 'ฟอกขาว' + (st.bleach == null ? ': ไม่มีข้อมูล' : ' ' + st.bleachCls.short)) + '</div>' +
      '<dl>' +
      item('อุณหภูมิผิวน้ำ' + (st.forecast ? ' (คาดการณ์)' : ''), f1(st.sst) + ' °C <small>(' + anomaly + ' จาก MMM)</small>') +
      item('ความร้อนสะสม (DHW)', f1(st.dhw) + ' <small>°C-สัปดาห์</small>') +
      item('การฟอกขาว', (st.bleach == null ? '–' : st.bleach + '%') + ' <small>สำรวจ ' + thDate(st.surveyDate, { day: 'numeric', month: 'short' }) + '</small>') +
      item('ปะการังตาย', (st.mortality == null ? '–' : st.mortality + '%')) +
      item('ปะการังมีชีวิตปกคลุม', (st.liveCover == null ? '–' : st.liveCover + '%') + ' <small>(ฐาน ' + site.baselineLiveCover + '%)</small>') +
      item('สถานภาพรายปี', esc(site.healthClass)) +
      item('พื้นที่แนวปะการัง', f0(site.reefAreaRai) + ' <small>ไร่</small>') +
      item('นักท่องเที่ยว', f0(site.visitorsPerYear) + ' <small>คน/ปี</small>') +
      item('มูลค่าท่องเที่ยว', f0(site.tourismValueMB) + ' <small>ล้านบาท/ปี</small>') +
      item('แปลงฟื้นฟูในพื้นที่', nCount + ' <small>แปลง</small>') +
      '</dl>' +
      '<div class="spark-h">DHW รายสัปดาห์ (°C-สัปดาห์) · เส้นประ = คาดการณ์</div>' + sparkHtml(site) +
      '<div class="rec"><b>ข้อเสนอแนะ: ' + esc(st.action.text) + '</b>' + esc(st.action.detail) + '</div>' +
      '</div>';
  }

  function nurseryPopup(n) {
    const site = D.sites.find(s => s.id === n.siteId);
    const st = site ? siteState(site, state.week) : null;
    return '<div class="pop"><h3>' + esc(n.name) + '</h3><div class="meta">' + esc(site ? site.name + ' · จ.' + site.province : '') +
      '<br>' + esc(n.agency) + '</div>' + (st ? '<div class="chips">' + chip(st.alert) + '</div>' : '') +
      '<dl><div><dt>กิ่งพันธุ์</dt><dd>' + f0(n.fragments) + ' <small>กิ่ง</small></dd></div>' +
      '<div><dt>อัตรารอด</dt><dd>' + n.survivalPct + '%</dd></div></dl></div>';
  }

  function legendHtml() {
    const mk = c => '<span class="mk' + (c.darkInk ? ' dark-ink' : '') + '" style="background:var(' + c.color + ')">' + c.icon + '</span>';
    return '<h4>การฟอกขาว (ผลสำรวจล่าสุด)</h4><ul>' +
      BLEACH.concat([NODATA]).map(c => '<li>' + mk(c) + esc(c.label) + '</li>').join('') + '</ul>' +
      '<h4>ความร้อนสะสมรอบแนวปะการัง (DHW)</h4>' +
      '<div class="ramp"><span style="background:var(--h1)"></span><span style="background:var(--h2)"></span><span style="background:var(--h3)"></span><span style="background:var(--h4)"></span></div>' +
      '<div class="ramp-lbl"><span>1–4</span><span>4–8</span><span>8–12</span><span>≥12</span></div>' +
      '<h4 style="margin-top:8px">การจัดการ</h4><ul>' +
      '<li><span class="ring"></span>เสนอปิดชั่วคราว</li>' +
      '<li><span class="sq"></span>แปลงอนุบาล/ฟื้นฟู</li>' +
      '<li><span class="parkline"></span>เขตอุทยาน (โดยประมาณ)</li></ul>' +
      '<div class="muted" style="margin-top:6px;font-size:11px">ขนาดวงกลม = พื้นที่แนวปะการัง</div>';
  }

  function initMap() {
    map = L.map('map', { zoomControl: true, minZoom: 5, maxZoom: 15 });

    const ocean = L.layerGroup([
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Ocean/World_Ocean_Base/MapServer/tile/{z}/{y}/{x}',
        { maxNativeZoom: 13, maxZoom: 15, attribution: 'Tiles © Esri — Esri, Garmin, GEBCO, NOAA NGDC และผู้ร่วมให้ข้อมูล' }),
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Ocean/World_Ocean_Reference/MapServer/tile/{z}/{y}/{x}',
        { maxNativeZoom: 13, maxZoom: 15 })
    ]);
    const esriCanvas = (name, attr) => L.layerGroup([
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_' + name + '_Base/MapServer/tile/{z}/{y}/{x}',
        { maxNativeZoom: 16, maxZoom: 18, attribution: attr }),
      L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_' + name + '_Reference/MapServer/tile/{z}/{y}/{x}',
        { maxNativeZoom: 16, maxZoom: 18 })
    ]);
    const lightGray = esriCanvas('Light_Gray', 'Tiles © Esri — Esri, HERE, Garmin, © OpenStreetMap contributors');
    const darkGray = esriCanvas('Dark_Gray', 'Tiles © Esri — Esri, HERE, Garmin, © OpenStreetMap contributors');
    const imagery = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      { maxZoom: 18, attribution: 'Tiles © Esri — Esri, Maxar, Earthstar Geographics' });
    baseLayers = { ocean, lightGray, darkGray, imagery };
    currentBase = document.documentElement.dataset.theme === 'dark' ? darkGray : ocean;
    currentBase.addTo(map);
    map.on('baselayerchange', e => { currentBase = e.layer; });

    // เขตอุทยาน (วงกลมโดยประมาณ — แทนที่ด้วย polygon จริง)
    parkLayer = L.layerGroup(D.parks.map(p => L.circle([p.lat, p.lon], {
      radius: p.radiusKm * 1000, color: css('--park'), weight: 1.5, dashArray: '5 4', fillOpacity: 0.04
    }).bindTooltip(esc(p.name) + (p.approximate ? '<br><small>ขอบเขตโดยประมาณ</small>' : ''), { sticky: true })));

    // ความร้อนสะสมรอบแต่ละแหล่ง (ข้อมูลจำลอง — ของจริงควรเป็น raster จาก NOAA CRW)
    heatLayer = L.layerGroup();
    D.sites.forEach(site => {
      // วงรัศมีเป็นพิกเซล: มองเห็นได้ทุกระดับซูม
      halos[site.id] = L.circleMarker([site.lat, site.lon], {
        radius: siteSize(site) / 2 + 13, stroke: false, fillOpacity: 0, interactive: false
      }).addTo(heatLayer);
    });

    closureLayer = L.layerGroup();

    siteLayer = L.layerGroup();
    D.sites.forEach(site => {
      const st = siteState(site, state.week);
      const s = siteSize(site);
      const mk = L.marker([site.lat, site.lon], { icon: siteIcon(site, st), riseOnHover: true, title: site.name, alt: site.name })
        .bindTooltip(tooltipHtml(site, st), { direction: 'top', offset: [0, -s / 2 - 2] })
        .bindPopup(() => popupHtml(site), { minWidth: 300, maxWidth: 330, autoPanPadding: [24, 24] });
      mk.on('popupopen', e => {
        state.selected = site.id;
        mk.setIcon(siteIcon(site, siteState(site, state.week)));
        // ให้ป๊อปอัปไม่สูงเกินกล่องแผนที่ (เลื่อนดูภายในได้)
        const maxH = Math.max(220, map.getSize().y - 90);
        if (e.popup.options.maxHeight !== maxH) { e.popup.options.maxHeight = maxH; e.popup.update(); }
      });
      mk.on('popupclose', () => { if (state.selected === site.id) state.selected = null; mk.setIcon(siteIcon(site, siteState(site, state.week))); });
      siteMarkers[site.id] = mk;
      mk.addTo(siteLayer);
    });

    nurseryLayer = L.layerGroup(D.nurseries.map(n => L.marker([n.lat, n.lon], {
      icon: L.divIcon({ className: 'nursery-icon', iconSize: [12, 12], html: '<div></div>' }), title: n.name
    }).bindPopup(() => nurseryPopup(n), { minWidth: 220 })));

    // ข้อมูลจริงล่าสุดจาก NOAA Coral Reef Watch ผ่าน NOAA CoastWatch ERDDAP WMS (ไม่ผูกกับแถบเวลา)
    // บริการนี้รองรับเฉพาะ EPSG:4326 / CRS:84 จึงต้องกำหนด crs ของชั้นนี้เอง
    // เลือกวันที่ได้ด้วยพารามิเตอร์ time เช่น time: '2024-05-15T12:00:00Z'
    noaaLayer = L.tileLayer.wms('https://coastwatch.noaa.gov/erddap/wms/noaacrwdhwDaily/request', {
      layers: 'noaacrwdhwDaily:degree_heating_week', format: 'image/png', transparent: true,
      version: '1.3.0', crs: L.CRS.EPSG4326, opacity: 0.7,
      attribution: 'NOAA Coral Reef Watch'
    });

    parkLayer.addTo(map);
    heatLayer.addTo(map);
    closureLayer.addTo(map);
    nurseryLayer.addTo(map);
    siteLayer.addTo(map);

    const overlays = {
      'แนวปะการัง: ระดับการฟอกขาว': siteLayer,
      'ความร้อนสะสม DHW (รอบแนวปะการัง)': heatLayer,
      'เสนอปิดชั่วคราว': closureLayer,
      'แปลงอนุบาล/ฟื้นฟูปะการัง': nurseryLayer,
      'เขตอุทยานแห่งชาติทางทะเล': parkLayer,
      'NOAA CRW: DHW ล่าสุด (ข้อมูลจริง)': noaaLayer
    };
    (D.extraLayers || []).forEach(x => { overlays[x.name] = L.geoJSON(x.geojson, { style: x.style }); });

    layerCtl = L.control.layers({
      'แผนที่มหาสมุทร (Esri)': ocean,
      'แผนที่สีเทาอ่อน (Esri)': lightGray,
      'แผนที่สีเทาเข้ม (Esri)': darkGray,
      'ภาพดาวเทียม (Esri)': imagery
    }, overlays, { collapsed: true, position: 'topright' }).addTo(map);

    L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(map);

    const legend = L.control({ position: 'bottomright' });
    legend.onAdd = () => {
      const div = L.DomUtil.create('details', 'map-legend');
      div.open = window.innerWidth > 1024 && map.getSize().y > 560;
      div.innerHTML = '<summary>คำอธิบายสัญลักษณ์</summary><div class="lg-body">' + legendHtml() + '</div>';
      L.DomEvent.disableClickPropagation(div);
      L.DomEvent.disableScrollPropagation(div);
      return div;
    };
    legend.addTo(map);

    fitScope(true);
  }

  function fitScope(instant) {
    const sites = activeSites();
    const b = L.latLngBounds(sites.map(s => [s.lat, s.lon]));
    map.fitBounds(b.pad(0.15), { maxZoom: 9, animate: !instant });
  }

  function updateMap() {
    const w = state.week;
    const ring = css('--text-1');
    closureLayer.clearLayers();
    D.sites.forEach(site => {
      const st = siteState(site, w);
      const mk = siteMarkers[site.id];
      const inScope = state.region === 'ALL' || site.region === state.region;
      mk.setIcon(siteIcon(site, st));
      mk.setOpacity(inScope ? 1 : 0.35);
      mk.setTooltipContent(tooltipHtml(site, st));
      const hc = heatColor(st.dhw);
      halos[site.id].setStyle({ fillColor: hc || '#000', fillOpacity: hc ? (inScope ? 0.45 : 0.12) : 0 });
      if (st.action.key === 'close' && inScope) {
        closureLayer.addLayer(L.circleMarker([site.lat, site.lon], {
          radius: siteSize(site) / 2 + 6, color: ring, weight: 2, dashArray: '3 3', fill: false, interactive: false
        }));
      }
      if (mk.isPopupOpen()) mk.getPopup().update();
    });
  }

  function selectSite(id) {
    const mk = siteMarkers[id];
    if (!mk) return;
    if (!map.hasLayer(siteLayer)) siteLayer.addTo(map);
    const target = mk.getLatLng();
    map.once('moveend', () => mk.openPopup());
    map.flyTo(target, Math.max(map.getZoom(), 9), { duration: 0.8 });
  }

  function setTheme(t) {
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem('coral-theme', t); } catch (e) { /* ignore */ }
    $('btnTheme').textContent = t === 'dark' ? 'โหมดสว่าง' : 'โหมดมืด';
    if (!map) return;
    const want = t === 'dark'
      ? (currentBase === baseLayers.ocean || currentBase === baseLayers.lightGray ? baseLayers.darkGray : null)
      : (currentBase === baseLayers.darkGray ? baseLayers.ocean : null);
    if (want) { map.removeLayer(currentBase); want.addTo(map); currentBase = want; }
    parkLayer.eachLayer(l => l.setStyle({ color: css('--park') }));
    updateAll();
  }

  // ---------------------------------------------------------------------------
  // วาดใหม่ทั้งหน้า
  // ---------------------------------------------------------------------------
  function updateAll() {
    const w = state.week;
    $('weekSlider').value = w;
    $('weekLabel').textContent = thDate(WEEKS[w]);
    $('forecastTag').hidden = w <= CUR;
    const S = summarize(w);
    const P = w > 0 ? summarize(w - 1) : null;
    const F = summarize(Math.min(w + 4, NW - 1));
    renderHeadline(S, F);
    renderKpis(S, P);
    renderDecisions(S, F);
    renderStatusBar(S);
    renderChart();
    renderChartTable();
    renderTable(S);
    updateMap();
  }

  // ---------------------------------------------------------------------------
  // เริ่มต้น
  // ---------------------------------------------------------------------------
  let theme = 'light';
  try { theme = localStorage.getItem('coral-theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'); } catch (e) { /* ignore */ }
  document.documentElement.dataset.theme = theme;
  $('btnTheme').textContent = theme === 'dark' ? 'โหมดสว่าง' : 'โหมดมืด';

  initHeader();
  initMap();
  updateAll();

  const tbody = document.querySelector('#priorityTable tbody');
  tbody.addEventListener('click', e => { const tr = e.target.closest('tr'); if (tr) selectSite(tr.dataset.id); });
  tbody.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const tr = e.target.closest('tr');
    if (tr) { e.preventDefault(); selectSite(tr.dataset.id); }
  });

  let rT;
  window.addEventListener('resize', () => { clearTimeout(rT); rT = setTimeout(() => { map.invalidateSize(); renderChart(); }, 150); });
  // จัดมุมมองใหม่หลังเลย์เอาต์นิ่ง (ขนาดกล่องแผนที่อาจเปลี่ยนหลังโหลดฟอนต์/กราฟ)
  setTimeout(() => { map.invalidateSize(); fitScope(true); }, 250);
})();
