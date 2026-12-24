/* ============================================================================
   CONTROLE DE IMPORTAÇÃO — excel.js
   • Importar planilha de preços do fornecedor (vira produtos + cotações).
   • Importar a planilha do pedido / proforma (vira o pedido, com as fotos
     que estiverem coladas na planilha).
   • Baixar a planilha de um pedido com o custo por peça.
   As bibliotecas (xlsx e jszip) só carregam quando alguém usa.
   ============================================================================ */

function carregarScript(src, pronto) {
  return new Promise((ok, falha) => {
    if (pronto()) { ok(pronto()); return; }
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => ok(pronto());
    s.onerror = () => { s.remove(); falha(new Error('Não consegui carregar ' + src.split('/').pop() + '. Confira a internet.')); };
    document.head.appendChild(s);
  });
}
const loadXLSX = () => carregarScript('https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js', () => window.XLSX);
const loadJSZip = () => carregarScript('https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js', () => window.JSZip);

// Valor de dinheiro escrito de qualquer jeito: "US$ 1,234.50", "1.234,50", "12,5".
const money = v => {
  let s = String(v).replace(/[^\d.,]/g, '');
  const c = s.lastIndexOf(','), d = s.lastIndexOf('.');
  if (c > -1 && d > -1) s = c > d ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (c > -1) s = /,\d{3}$/.test(s) && !/,\d{1,2}$/.test(s) ? s.replace(/,/g, '') : s.replace(/,/g, '.');
  return parseFloat(s) || 0;
};

// Foto pequena (até 260 px, JPEG) pra guardar junto com o produto.
function reduzirFoto(blob, lado) {
  lado = lado || 260;
  return new Promise((ok, falha) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const r = Math.min(1, lado / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * r)), h = Math.max(1, Math.round(img.height * r));
      const cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      let q = 0.8, d = cv.toDataURL('image/jpeg', q);
      while (d.length > 40000 && q > 0.3) { q -= 0.1; d = cv.toDataURL('image/jpeg', q); }
      ok(d);
    };
    img.onerror = () => { URL.revokeObjectURL(url); falha(new Error('Imagem inválida.')); };
    img.src = url;
  });
}

/* ---------- Ler a planilha ---------- */

const isTot = v => /^\s*(sub ?total|total|grand total|合计|总计|小计)/i.test(String(v || ''));

function sheetRows(X, ws) {
  const out = [];
  if (!ws['!ref']) return out;
  const rg = X.utils.decode_range(ws['!ref']);
  for (let r = rg.s.r; r <= rg.e.r; r++) {
    const row = []; let algum = false;
    for (let c = rg.s.c; c <= rg.e.c; c++) {
      const cell = ws[X.utils.encode_cell({ r, c })];
      let v = cell ? (cell.w != null ? cell.w : cell.v != null ? String(cell.v) : '') : '';
      if (/DISPIMG/i.test(String(cell && cell.f || '') + v)) v = '';
      row.push(v);
      if (String(v).trim()) algum = true;
    }
    if (algum) { row.__r = r; out.push(row); }
  }
  return out;
}

// Fotos coladas na planilha (desenhos do Excel e "imagem na célula" do WPS), por linha.
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
async function extrairFotos(buf, X, wb, nomeAba) {
  const JS = await loadJSZip(), zip = await JS.loadAsync(buf), out = new Map(), REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const rd = p => zip.file(p) ? zip.file(p).async('string') : Promise.resolve(null);
  const bin = p => zip.file(p) ? zip.file(p).async('blob') : Promise.resolve(null);
  const xml = t => new DOMParser().parseFromString(t, 'application/xml');
  const relp = p => p.replace(/([^/]+)$/, '_rels/$1.rels');
  const rels = async p => { const t = await rd(p), m = {}; if (!t) return m; for (const r of xml(t).getElementsByTagName('Relationship')) m[r.getAttribute('Id')] = r.getAttribute('Target'); return m; };
  const res = (base, t) => { if (t.startsWith('/')) return t.slice(1); const pa = base.split('/'); pa.pop(); for (const g of t.split('/')) { if (g === '..') pa.pop(); else if (g !== '.') pa.push(g); } return pa.join('/'); };
  const mk = async (path, row, to) => { const ext = (path.split('.').pop() || '').toLowerCase(); if (!MIME[ext]) return; const b = await bin(path); if (!b) return; if (!out.has(row)) out.set(row, { blob: new Blob([b], { type: MIME[ext] }), to: to != null ? to : row }); };
  const emb = bl => bl && (bl.getAttribute('r:embed') || bl.getAttributeNS(REL, 'embed'));
  const wx = await rd('xl/workbook.xml');
  let sp = 'xl/worksheets/sheet1.xml';
  if (wx) {
    const sh = [...xml(wx).getElementsByTagName('sheet')];
    const um = sh.find(x => x.getAttribute('name') === nomeAba) || sh[0];
    const rid = um && (um.getAttribute('r:id') || um.getAttributeNS(REL, 'id'));
    const wr = await rels('xl/_rels/workbook.xml.rels');
    if (rid && wr[rid]) sp = res('xl/workbook.xml', wr[rid]);
  }
  const sr = await rels(relp(sp));
  for (const t of Object.values(sr)) {
    if (!/drawing/i.test(t) || /vml/i.test(t)) continue;
    const dp = res(sp, t), dt = await rd(dp);
    if (!dt) continue;
    const dr = await rels(relp(dp)), dx = xml(dt);
    for (const an of [...dx.getElementsByTagNameNS('*', 'twoCellAnchor'), ...dx.getElementsByTagNameNS('*', 'oneCellAnchor')]) {
      const fr = an.getElementsByTagNameNS('*', 'from')[0], to = an.getElementsByTagNameNS('*', 'to')[0], e = emb(an.getElementsByTagNameNS('*', 'blip')[0]);
      if (!fr || !e || !dr[e]) continue;
      const row = +fr.getElementsByTagNameNS('*', 'row')[0].textContent, rt = to ? +to.getElementsByTagNameNS('*', 'row')[0].textContent : row;
      await mk(res(dp, dr[e]), row, rt);
    }
  }
  const ci = await rd('xl/cellimages.xml');
  if (ci) {
    const cr = await rels('xl/_rels/cellimages.xml.rels'), byId = {};
    for (const pic of xml(ci).getElementsByTagNameNS('*', 'pic')) {
      const nm = pic.getElementsByTagNameNS('*', 'cNvPr')[0] && pic.getElementsByTagNameNS('*', 'cNvPr')[0].getAttribute('name'), e = emb(pic.getElementsByTagNameNS('*', 'blip')[0]);
      if (nm && e && cr[e]) byId[nm] = res('xl/cellimages.xml', cr[e]);
    }
    const ws = wb.Sheets[nomeAba];
    for (const a in ws) {
      if (a[0] === '!') continue;
      const c = ws[a], m = (String(c.f || '') + ' ' + String(c.v || '')).match(/DISPIMG\(\s*"([^"]+)"/i);
      if (m && byId[m[1]]) await mk(byId[m[1]], X.utils.decode_cell(a).r);
    }
  }
  return out;
}
function fotoDaLinha(fotos, r) {
  if (r == null || !fotos.size) return null;
  if (fotos.has(r)) return fotos.get(r);
  for (const [k, v] of fotos) if (k < r && v.to >= r) return v;
  return null;
}

/* ---------- Adivinhar as colunas ---------- */

const PAT = { sku: [/(item ?no|part ?no|p\/n|code|c[oó]d|model|ref|sku|art\.?|货号|型号|编号|item)/i], nome: [/(desc|name|product|produto|nome|品名|名称|描述)/i], qtd: [/(q'?ty|quant|qtd|数量|^pcs$)/i], preco: [/(unit ?price|u\/ ?price|price ?\/|pre[cç]o ?unit|valor ?unit|单价)/i, /(price|pre[cç]o|fob|usd|us\$)/i], total: [/(amount|total|valor total|subtotal|金额|总价|总额)/i], oem: [/(oem|original|原厂)/i], ncm: [/(ncm|hs ?code|海关)/i], moq: [/(moq|min|最小|起订)/i] };
const COLS_PEDIDO = [['sku', 'Código'], ['nome', 'Descrição'], ['qtd', 'Quantidade'], ['preco', 'Preço unitário US$'], ['total', 'Valor total US$'], ['oem', 'Número OEM'], ['ncm', 'NCM / HS code']];
const COLS_PRECOS = [['sku', 'Código do fornecedor'], ['nome', 'Descrição'], ['preco', 'Preço US$'], ['moq', 'MOQ'], ['oem', 'Número OEM'], ['ncm', 'NCM / HS code']];

function adivinharColunas(head, rows, quais) {
  const nc = Math.max(head.length, ...rows.slice(0, 80).map(r => r.length));
  const amostra = rows.filter(r => !r.some(isTot)).slice(0, 80);
  const numShare = i => { const v = amostra.map(r => String(r[i] == null ? '' : r[i]).trim()).filter(Boolean); return v.length ? v.filter(x => money(x) > 0 && !/[a-z]{3,}/i.test(x.replace(/us\$|usd|rmb|pcs|un/ig, ''))).length / v.length : 0; };
  const col = {}, usada = new Set();
  const pick = (k, precisaNum) => { for (const re of PAT[k]) { const i = head.findIndex((h, j) => !usada.has(j) && re.test(String(h).trim()) && String(h).trim().toLowerCase() !== 'unit' && (!precisaNum || numShare(j) >= .5)); if (i > -1) { usada.add(i); return i; } } return -1; };
  ['qtd', 'preco', 'total', 'moq'].filter(k => quais.includes(k)).forEach(k => { col[k] = pick(k, true); });
  ['sku', 'nome', 'oem', 'ncm'].filter(k => quais.includes(k)).forEach(k => { col[k] = pick(k); });
  // Sem cabeçalho de preço: acha a coluna que, vezes a quantidade, dá o total.
  if (quais.includes('qtd') && col.preco < 0 && col.qtd > -1) {
    const nums = [...Array(nc).keys()].filter(i => !usada.has(i) && numShare(i) >= .6);
    fora: for (const c of nums) for (const t of [...nums, col.total].filter(t => t > -1 && t !== c)) {
      let ok = 0, n = 0;
      for (const r of amostra) { const q = money(r[col.qtd]), pc = money(r[c]), tt = money(r[t]); if (q > 0 && pc > 0 && tt > 0) { n++; if (Math.abs(q * pc - tt) <= Math.max(.02 * tt, .011)) ok++; } }
      if (n >= 2 && ok / n >= .6) { col.preco = c; usada.add(c); if (col.total < 0) { col.total = t; usada.add(t); } break fora; }
    }
  }
  return { col, nc };
}

// Lê o arquivo, acha a linha do cabeçalho e devolve linhas + colunas sugeridas.
async function lerPlanilha(file, quais, comFotos) {
  const X = await loadXLSX();
  const buf = await file.arrayBuffer();
  const wb = X.read(buf, { type: 'array', cellFormula: true });
  const nomeAba = wb.SheetNames[0];
  const all = sheetRows(X, wb.Sheets[nomeAba]);
  let fotos = new Map();
  if (comFotos && /\.xlsx$/i.test(file.name)) { try { fotos = await extrairFotos(buf, X, wb, nomeAba); } catch (err) { console.error(err); } }
  const pontos = r => Object.values(PAT).flat().filter(re => r.some(c => re.test(String(c).trim()))).length;
  let hi = 0, melhor = 0;
  all.slice(0, 40).forEach((r, i) => { const sc = pontos(r); if (sc > melhor) { melhor = sc; hi = i; } });
  let head = (all[hi] || []).map(String);
  if (all[hi + 1] && pontos(all[hi + 1]) >= 2 && !all[hi + 1].some(c => money(c) > 0)) { head = head.map((h, i) => (h + ' ' + (all[hi + 1][i] || '')).trim()); hi++; }
  const rows = all.slice(hi + 1);
  const { col, nc } = adivinharColunas(head, rows, quais);
  return { nomeAba, head, rows, col, nc, fotos };
}

function htmlMapaColunas(pl, defs, obrig) {
  const opts = k => `<option value="">(não tem)</option>` + Array.from({ length: pl.nc }, (_, i) => `<option value="${i}" ${i === pl.col[k] ? 'selected' : ''}>${esc(pl.head[i] || 'Coluna ' + (i + 1))}</option>`).join('');
  return `<p style="font-size:.84rem;margin-bottom:10px"><b>${pl.rows.length}</b> linhas na aba “${esc(pl.nomeAba)}”. Confira se as colunas estão certas:</p>
    <div class="mapa-colunas">${defs.map(([k, l]) => `<div class="field"><label for="m_${k}">${l}${obrig.includes(k) ? ' *' : ''}</label><select id="m_${k}">${opts(k)}</select></div>`).join('')}</div>
    <p class="resumo-importacao" id="impResumo" style="margin-top:12px"></p>
    <div class="table-wrap" style="margin-top:12px;max-height:220px"><table><thead><tr>${pl.head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${pl.rows.slice(0, 4).map(r => `<tr>${pl.head.map((_, i) => `<td>${esc(r[i])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function lerMapa(defs) {
  const col = {};
  defs.forEach(([k]) => { const v = $('#m_' + k) ? $('#m_' + k).value : ''; col[k] = v === '' ? -1 : +v; });
  return col;
}

/* ---------- Planilha de preços do fornecedor ---------- */

function formImportarPrecos(fid) {
  if (!S.fornecedores.length) { toast('Cadastre um fornecedor primeiro'); location.hash = 'fornecedores'; return; }
  let pl = null;
  const parse = col => {
    const g = (r, k) => col[k] < 0 ? '' : String(r[col[k]] == null ? '' : r[col[k]]).trim();
    return pl.rows.filter(r => !r.some(isTot)).map(r => ({ sku: g(r, 'sku'), nome: g(r, 'nome'), preco: money(g(r, 'preco')), moq: N(g(r, 'moq')), oem: g(r, 'oem'), ncm: g(r, 'ncm') }))
      .filter(x => (x.nome || x.sku) && x.preco > 0).slice(0, 3000);
  };
  const resumo = () => { const el = $('#impResumo'); if (!el || !pl) return; const its = parse(lerMapa(COLS_PRECOS)); el.innerHTML = `<b>${its.length}</b> produtos com preço vão entrar.` + (its.length ? '' : ' <span class="texto-ruim">Escolha as colunas de descrição (ou código) e de preço.</span>'); };
  modal({
    titulo: 'Importar planilha de preços',
    larga: true,
    botao: 'Importar',
    html: campos([{ k: 'fornecedorId', l: 'Fornecedor desta planilha', t: 'select', o: opcoesFornecedores(), r: 1, v: fid || '' }]) +
      `<div class="field"><label for="impArq">Planilha (Excel ou CSV)</label><input id="impArq" type="file" accept=".xlsx,.xls,.csv"><span class="label-dica">Uma linha por produto, com descrição (ou código) e preço em US$.</span></div><div class="inteiro" id="impMapa"></div>
      <p class="dica inteiro">Produto com o mesmo código ou a mesma descrição é atualizado; a cotação deste fornecedor recebe o preço novo.</p>`,
    salvar: async fd => {
      if (!pl) throw new Error('Escolha a planilha');
      if (!fd.fornecedorId) throw new Error('Escolha o fornecedor');
      const its = parse(lerMapa(COLS_PRECOS));
      if (!its.length) throw new Error('Nenhuma linha com descrição e preço');
      let novos = 0;
      its.forEach(x => {
        let p = S.produtos.find(p => x.sku && p.sku && p.sku.toLowerCase() === x.sku.toLowerCase()) || S.produtos.find(p => x.nome && String(p.nome).toLowerCase() === x.nome.toLowerCase());
        if (!p) { p = salvar('produtos', { nome: x.nome || x.sku, sku: x.sku, oem: x.oem, ncm: x.ncm, un: 'pç' }); novos++; }
        else if ((x.oem && !p.oem) || (x.ncm && !p.ncm)) p = salvar('produtos', { ...p, oem: p.oem || x.oem, ncm: p.ncm || x.ncm });
        const c = S.cotacoes.find(c => c.produtoId === p.id && c.fornecedorId === fd.fornecedorId);
        salvar('cotacoes', { ...(c || {}), produtoId: p.id, fornecedorId: fd.fornecedorId, preco: x.preco, moq: x.moq || (c && c.moq) || '', data: hoje(), obs: 'Importado da planilha de preços' });
      });
      toast(`${its.length} preços importados, ${novos} produtos novos`);
      UI.pf = fd.fornecedorId; UI.pq = '';
      location.hash = 'produtos'; render();
    }
  });
  $('#impArq').onchange = async e => {
    const file = e.target.files[0]; if (!file) return;
    const box = $('#impMapa'); box.innerHTML = '<p class="muted">Lendo a planilha…</p>';
    try {
      pl = await lerPlanilha(file, COLS_PRECOS.map(c => c[0]), false);
      box.innerHTML = htmlMapaColunas(pl, COLS_PRECOS, ['nome', 'preco']);
      box.querySelectorAll('select').forEach(s => s.addEventListener('change', resumo));
      resumo();
    } catch (err) { console.error(err); pl = null; box.innerHTML = `<p class="texto-ruim">${esc(err.message && err.message.startsWith('Não consegui') ? err.message : 'Não consegui ler este arquivo. Salve como .xlsx ou .csv e tente de novo.')}</p>`; }
  };
}

/* ---------- Planilha do pedido / proforma ---------- */

function formImportarPedido(pid) {
  if (!S.fornecedores.length) { toast('Cadastre um fornecedor primeiro'); location.hash = 'fornecedores'; return; }
  const ped = pid ? PED(pid) : null;
  let pl = null;
  const parse = col => {
    const g = (r, k) => col[k] < 0 ? '' : String(r[col[k]] == null ? '' : r[col[k]]).trim();
    return pl.rows.filter(r => !r.some(isTot)).map(r => {
      const q = money(g(r, 'qtd')), pu = money(g(r, 'preco')), tt = money(g(r, 'total'));
      return { row: r.__r, sku: g(r, 'sku'), nome: g(r, 'nome'), q, preco: pu > 0 ? pu : (tt > 0 && q > 0 ? Math.round(tt / q * 10000) / 10000 : 0), oem: g(r, 'oem'), ncm: g(r, 'ncm') };
    }).filter(x => (x.sku || x.nome) && x.q > 0).slice(0, 3000);
  };
  const resumo = () => {
    const el = $('#impResumo'); if (!el || !pl) return;
    const col = lerMapa(COLS_PEDIDO), its = parse(col), comPreco = its.filter(x => x.preco > 0).length, tot = soma(its, x => x.q * x.preco);
    const comFoto = its.filter(x => fotoDaLinha(pl.fotos, x.row)).length;
    el.innerHTML = `<b>${its.length}</b> peças · <b>${comPreco}</b> com preço · <b>${comFoto}</b> com foto · total <b>${fU(tot)}</b>` +
      (col.preco < 0 && col.total < 0 ? '<br><span class="texto-ruim">Não achei a coluna de preço: escolha “Preço unitário US$” ou “Valor total US$” acima.</span>'
        : comPreco < its.length ? `<br><span class="texto-aviso">${its.length - comPreco} peça(s) sem preço: confira a coluna escolhida.</span>` : '');
  };
  modal({
    titulo: ped ? 'Atualizar ' + ped.num + ' pela planilha' : 'Importar pedido do Excel',
    larga: true,
    botao: ped ? 'Atualizar pedido' : 'Importar',
    html: (ped ? `<p class="inteiro" style="font-size:.86rem">Quantidades e preços do pedido <b>${esc(ped.num)}</b> serão atualizados pela planilha. Peças que não estão no pedido são acrescentadas.</p>`
      : campos([{ k: 'fornecedorId', l: 'Fornecedor', t: 'select', o: opcoesFornecedores(), r: 1 }, { k: 'num', l: 'Número do pedido', v: proximoNumero(), r: 1 }, { k: 'pi', l: 'Nº da proforma (PI) / invoice' }, { k: 'status', l: 'Etapa', t: 'select', o: ETAPAS }], {})) +
      `<div class="field inteiro"><label for="impArq">Planilha do pedido (Excel ou CSV)</label><input id="impArq" type="file" accept=".xlsx,.xls,.csv"><span class="label-dica">Uma linha por peça: código ou descrição, quantidade e preço em US$. Linhas de total são ignoradas. Fotos coladas na planilha (.xlsx) entram nos produtos.</span></div>
      <div class="inteiro" id="impMapa"></div>
      <p class="dica inteiro">Peça já cadastrada (mesmo código, OEM ou descrição) é reaproveitada; as novas entram em Produtos.</p>`,
    salvar: async (fd, botao) => {
      if (!pl) throw new Error('Escolha a planilha');
      const col = lerMapa(COLS_PEDIDO);
      if (col.qtd < 0 || (col.nome < 0 && col.sku < 0)) throw new Error('Indique a coluna de quantidade e a de código ou descrição');
      const its = parse(col);
      if (!its.length) throw new Error('Nenhuma linha com peça e quantidade');
      const fid = ped ? ped.fornecedorId : fd.fornecedorId;
      if (!fid) throw new Error('Escolha o fornecedor');
      const f = F(fid);
      const itens = ped ? JSON.parse(JSON.stringify(ped.itens || [])) : [];
      const fotos = [];
      let novos = 0, atualizados = 0;
      for (let n = 0; n < its.length; n++) {
        const x = its[n];
        const oems = String(x.oem || '').split('/').map(normO).filter(o => o.length >= 4);
        let p = S.produtos.find(p => x.sku && p.sku && p.sku.toUpperCase() === x.sku.toUpperCase())
          || (oems.length ? S.produtos.find(p => p.oem && String(p.oem).split('/').map(normO).some(o => oems.includes(o))) : null)
          || (x.nome ? S.produtos.find(p => String(p.nome).toLowerCase() === x.nome.toLowerCase()) : null);
        if (!p) { p = salvar('produtos', { nome: x.nome || x.sku, sku: x.sku, oem: x.oem, ncm: x.ncm, un: 'pç' }); novos++; }
        else if ((x.nome && (p.nome === p.sku || !p.nome)) || (x.oem && !p.oem) || (x.ncm && !p.ncm)) p = salvar('produtos', { ...p, nome: (p.nome === p.sku || !p.nome) && x.nome ? x.nome : p.nome, oem: p.oem || x.oem, ncm: p.ncm || x.ncm });
        if (x.preco > 0) {
          const c = S.cotacoes.find(c => c.produtoId === p.id && c.fornecedorId === fid);
          salvar('cotacoes', { ...(c || {}), produtoId: p.id, fornecedorId: fid, preco: x.preco, data: hoje(), obs: 'Do pedido ' + (ped ? ped.num : fd.num) });
        }
        const ft = fotoDaLinha(pl.fotos, x.row);
        if (ft && !FOTOS[p.id] && !fotos.some(z => z.id === p.id)) {
          try { fotos.push({ id: p.id, foto: await reduzirFoto(ft.blob) }); } catch (err) { console.error(err); }
        }
        const ex = itens.find(i => i.produtoId === p.id);
        if (ex) { if (ped) { ex.q = x.q; if (x.preco > 0) { ex.preco = x.preco; atualizados++; } } else ex.q = N(ex.q) + x.q; }
        else itens.push({ produtoId: p.id, q: x.q, preco: x.preco || 0, ii: N(p.ii), ipi: N(p.ipi) });
        if (n % 10 === 9) botao.textContent = `Importando ${n + 1}/${its.length}…`;
      }
      let pedidoFinal;
      if (ped) pedidoFinal = salvar('pedidos', { ...PED(ped.id), itens });
      else pedidoFinal = salvar('pedidos', { num: fd.num, fornecedorId: fid, data: hoje(), status: fd.status || 'rasc', pi: fd.pi, incoterm: (f && f.incoterm) || 'FOB', condPgto: (f && f.condPgto) || '', itens, datas: { [fd.status || 'rasc']: hoje() }, pagamentos: [] });
      if (fotos.length) {
        botao.textContent = `Enviando ${fotos.length} fotos…`;
        try { await salvarFotos(fotos); } catch (err) { console.error(err); toast('As fotos não subiram: ' + err.message); }
      }
      toast(ped ? `${atualizados} preço(s) atualizado(s) em ${ped.num}${fotos.length ? ` e ${fotos.length} foto(s)` : ''}`
        : `${itens.length} itens no pedido ${fd.num}${novos ? `, ${novos} produtos novos` : ''}${fotos.length ? `, ${fotos.length} fotos` : ''}`);
      UI.ped = pedidoFinal.id; UI.aba = 'itens'; UI.iq = '';
      location.hash = 'pedidos'; render();
    }
  });
  $('#impArq').onchange = async e => {
    const file = e.target.files[0]; if (!file) return;
    const box = $('#impMapa'); box.innerHTML = '<p class="muted">Lendo a planilha…</p>';
    try {
      pl = await lerPlanilha(file, COLS_PEDIDO.map(c => c[0]), true);
      box.innerHTML = htmlMapaColunas(pl, COLS_PEDIDO, ['qtd']);
      box.querySelectorAll('select').forEach(s => s.addEventListener('change', resumo));
      resumo();
    } catch (err) { console.error(err); pl = null; box.innerHTML = `<p class="texto-ruim">${esc(err.message && err.message.startsWith('Não consegui') ? err.message : 'Não consegui ler este arquivo. Salve como .xlsx ou .csv e tente de novo.')}</p>`; }
  };
}

/* ---------- Baixar a planilha do pedido (itens + custo por peça) ---------- */

async function baixarPlanilhaPedido(pid) {
  const p = PED(pid); if (!p) return;
  let X;
  try { X = await loadXLSX(); } catch (err) { toast(err.message); return; }
  const c = custo(p), cr = S.aj.creditos === 'sim';
  const porItem = new Map(c.L.map(x => [x.i, x]));
  const cab = ['Código', 'Produto', 'OEM', 'NCM', 'Qtd', 'Preço unit. US$', 'Total US$', 'II %', 'IPI %', 'Custo por peça R$'].concat(cr ? ['Sem créditos R$'] : []).concat(['Fator']);
  const linhas = (p.itens || []).map(i => {
    const pr = P(i.produtoId) || {}, x = porItem.get(i);
    return [pr.sku || '', pr.nome || '', pr.oem || '', pr.ncm || '', N(i.q), N(i.preco), N(i.q) * N(i.preco), N(i.ii), N(i.ipi), x ? Math.round(x.un * 100) / 100 : '']
      .concat(cr ? [x ? Math.round(x.unL * 100) / 100 : ''] : []).concat([x ? Math.round(x.fator * 10000) / 10000 : '']);
  });
  const wb = X.utils.book_new();
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([cab, ...linhas]), 'Itens e custo');
  const fo = F(p.fornecedorId) || {};
  const resumo = [['Pedido', p.num], ['Fornecedor', fo.nome || ''], ['Etapa', etL(p.status)], ['Incoterm', p.incoterm || ''], ['Total US$', c.fob], ['Câmbio da DUIMP', c.cDI], ['Regra', c.r27 ? '2027 (CBS/IBS)' : '2026 (PIS/COFINS)'], [],
    ['Mercadoria R$', c.T('prod')], ['Frete e seguro R$', c.T('frs')], ['II R$', c.T('ii')], ['IPI R$', c.T('ipi')], ['PIS R$', c.T('pis')], ['COFINS R$', c.T('cof')], ['CBS R$', c.T('cbs')], ['IBS R$', c.T('ibs')], ['ICMS R$', c.T('icm')], ['Siscomex R$', c.T('s')], ['AFRMM R$', c.T('a')], ['Despesas aduaneiras R$', c.T('da')], ['Despesas locais R$', c.T('dl')], ['Valores por fora R$', c.T('pf')], ['Custo total R$', c.T('tot')]]
    .map(l => l.length === 2 && typeof l[1] === 'number' ? [l[0], Math.round(l[1] * 100) / 100] : l);
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(resumo), 'Resumo');
  X.writeFile(wb, String(p.num || 'pedido').replace(/[\\/:*?"<>|]+/g, '_') + '.xlsx');
}

/* ---------- Planilha de cotação (lista de faltantes → fornecedor) ---------- */
// Sai com as fotos dentro das células. Usa a biblioteca ExcelJS (a xlsx não grava imagem).

const loadExcelJS = () => carregarScript('https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js', () => window.ExcelJS);

function baixarArquivo(blob, nome) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nome;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

const tamanhoImagem = src => new Promise(ok => { const i = new Image(); i.onload = () => ok({ w: i.naturalWidth, h: i.naturalHeight }); i.onerror = () => ok(null); i.src = src; });

// Nome da marca em inglês, pra planilha que vai ao fornecedor.
const MARCA_EN = { MB: 'Mercedes-Benz', Volvo: 'Volvo', Scania: 'Scania', Daf: 'DAF', Iveco: 'Iveco', Diversos: 'Various' };
// Senha só pra travar a planilha que vai ao fornecedor (evita mexer sem querer; não protege nada sigiloso).
const SENHA_PLANILHA = 'BHCabines';
const TITULO_MARCA = m => m === 'Diversos' ? 'OTHER BRANDS (VARIOUS)' : MARCA_EN[m].toUpperCase() + ' PARTS';

// Planilha genérica: serve pra mandar a vários fornecedores (não leva o nome de nenhum).
const TITULO_EXTRAS = 'ADDITIONAL ITEMS (not in this quotation)', LINHAS_EXTRAS = 10;
async function baixarPlanilhaCotacao(linhas, marcasNoNome, num) {
  const EJ = await loadExcelJS();
  const wb = new EJ.Workbook();
  wb.creator = 'BH Cabines';
  const ws = wb.addWorksheet('RFQ', { views: [{ state: 'frozen', ySplit: 6 }], pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 } });
  // [cabeçalho, largura, coluna do fornecedor?]
  const COL = [['No.', 5], ['Photo', 13], ['Our part code', 16], ['Brand', 17], ['OEM / Original code', 22], ['Our notes', 34], ['Qty', 8],
    ['Your part code', 18, 1], ['Unit price (USD)', 14, 1], ['Lead time (days)', 12, 1], ['Remarks', 26, 1], ['ref', 4]];
  ws.columns = COL.map(([, w]) => ({ width: w }));
  ws.getColumn(COL.length).hidden = true;   // id da linha, pra ler a resposta depois
  const LARANJA = 'FFEA5B0C', OURO = 'FFB7791F', AMARELO = 'FFFFF4CC', BORDA = { style: 'thin', color: { argb: 'FFD6D3CE' } };
  const borda = { top: BORDA, left: BORDA, bottom: BORDA, right: BORDA };
  const ult = String.fromCharCode(64 + COL.length - 1);   // K

  // Cabeçalho: título + número da cotação; quem é o fornecedor ele mesmo preenche (a planilha é genérica).
  ws.mergeCells('A1:G1');
  Object.assign(ws.getCell('A1'), { value: 'REQUEST FOR QUOTATION' }).font = { bold: true, size: 16, color: { argb: LARANJA } };
  ws.mergeCells(`H1:${ult}1`);
  const cNum = ws.getCell('H1');
  cNum.value = 'Quotation No.: ' + rfqNum(num);
  cNum.font = { bold: true, size: 14, color: { argb: LARANJA } };
  cNum.alignment = { horizontal: 'right', vertical: 'middle' };
  ws.mergeCells(`A2:${ult}2`);
  Object.assign(ws.getCell('A2'), { value: `From: BH Cabines    ·    Date: ${fD(hoje())}` }).font = { size: 11 };
  [['Your company name:', 3], ['Salesperson name:', 4]].forEach(([rot, r]) => {
    ws.mergeCells(`A${r}:C${r}`);
    const l = ws.getCell('A' + r);
    l.value = rot; l.font = { bold: true, size: 11 }; l.alignment = { horizontal: 'right', vertical: 'middle' };
    ws.mergeCells(`D${r}:H${r}`);
    ['D', 'E', 'F', 'G', 'H'].forEach(c => {
      const v = ws.getCell(c + r);
      v.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: AMARELO } };
      v.border = borda; v.protection = { locked: false };
      v.alignment = { horizontal: 'center', vertical: 'middle' }; v.font = { bold: true, size: 12 };
    });
    ws.getRow(r).height = 22;
  });
  ws.mergeCells(`A5:${ult}5`);
  Object.assign(ws.getCell('A5'), { value: 'Please write your company name and salesperson name above, then fill in the yellow columns: your part code, unit price (USD, FOB), production lead time and remarks. Please check "Our notes": it tells the exact version we need. Leave the price blank if you do not have the part. Extra parts not in the list go in the blue area at the end. The other cells are locked. Thank you!' }).font = { italic: true, size: 10, color: { argb: 'FF666666' } };
  ws.getCell('A5').alignment = { wrapText: true, vertical: 'middle' };
  ws.getRow(5).height = 44;
  ws.getRow(1).height = 24;

  const cab = ws.getRow(6);
  COL.forEach(([h, , dele], i) => {
    const c = cab.getCell(i + 1);
    c.value = h;
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: dele ? OURO : LARANJA } };
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    c.border = borda;
  });
  cab.height = 30;

  // Uma folha só, dividida em blocos: cada marca com uma faixa de título em cima das peças dela.
  const blocos = MARCAS.map(m => [m, linhas.filter(x => marcaDe(x) === m)]).filter(([, l]) => l.length);
  let r = 7, n = 0;
  for (const [m, doBloco] of blocos) {
    ws.mergeCells(`A${r}:${ult}${r}`);
    const t = ws.getCell(`A${r}`);
    t.value = `${TITULO_MARCA(m)}   ·   ${doBloco.length} ${doBloco.length === 1 ? 'item' : 'items'}`;
    t.font = { bold: true, size: 12, color: { argb: 'FF9A3A06' } };
    t.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDE3D3' } };
    t.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    t.border = borda;
    ws.getRow(r).height = 24;
    r++;
    for (const x of doBloco) {
    const row = ws.getRow(r);
    const M = v => String(v || '').toUpperCase();   // na planilha do fornecedor sai tudo em maiúsculo
    row.values = [++n, '', M(x.cod), M(MARCA_EN[m]), M(x.oem), M(x.obs), N(x.q) || '', '', '', '', '', x.id];
    const src = fotoDaFalta(x);
    const ext = (src.match(/^data:image\/(jpeg|png);base64,/) || [])[1];
    row.height = ext ? 62 : 22;
    COL.forEach(([, , dele], j) => {
      const c = row.getCell(j + 1);
      c.border = borda;
      c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      // só as colunas amarelas ficam liberadas pro fornecedor escrever; o resto fica travado
      if (dele) { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: AMARELO } }; c.protection = { locked: false }; }
    });
    // observação nossa: célula em vermelho fraco pra chamar atenção
    row.getCell(6).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDE0E0' } };
    row.getCell(6).font = { bold: true, color: { argb: 'FFB91C1C' } };
    row.getCell(7).numFmt = '#,##0';
    row.getCell(9).numFmt = '#,##0.00##';
    if (ext) {
      // Cabe num quadro de 74 px, centralizado na célula da foto (coluna B ≈ 96 px × linha 62 pt ≈ 83 px).
      const d = (await tamanhoImagem(src)) || { w: 74, h: 74 };
      const k = Math.min(74 / d.w, 74 / d.h), w = Math.round(d.w * k), h = Math.round(d.h * k);
      const img = wb.addImage({ base64: src, extension: ext });
      ws.addImage(img, { tl: { col: 1 + (96 - w) / 2 / 96, row: r - 1 + (83 - h) / 2 / 83 }, ext: { width: w, height: h }, editAs: 'oneCell' });
    }
    r++;
    }
  }
  // Itens a mais: área azul no fim com linhas em branco liberadas, pro fornecedor cotar peças que não estão na lista
  // (pedido urgente feito por telefone). Excel sem macro não tem botão que cria linha; ele pode inserir linhas aqui.
  const AZUL = 'FFDBEAFE', AZUL_ESC = 'FF1D4ED8', AZUL_MED = 'FF3B82F6';
  r++;
  ws.mergeCells(`A${r}:${ult}${r}`);
  const tx = ws.getCell('A' + r);
  tx.value = TITULO_EXTRAS + '   ·   Only if you are also quoting parts that are NOT in the list above: describe the part, paste its photo in the Photo cell and fill in the blue cells. Need more lines? Insert rows inside this blue area.';
  tx.font = { bold: true, size: 11, color: { argb: 'FFFFFFFF' } };
  tx.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: AZUL_ESC } };
  tx.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true, indent: 1 };
  ws.getRow(r).height = 36;
  r++;
  const cabX = ws.getRow(r);
  cabX.values = ['+', 'Photo', 'Part description / OEM code', '', '', '', 'Qty', 'Your part code', 'Unit price (USD)', 'Lead time (days)', 'Remarks'];
  ws.mergeCells(`C${r}:F${r}`);
  for (let j = 1; j < COL.length; j++) {
    const c = cabX.getCell(j);
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: AZUL_MED } };
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    c.border = borda;
  }
  cabX.height = 30;
  r++;
  for (let i = 0; i < LINHAS_EXTRAS; i++, r++) {
    const row = ws.getRow(r);
    row.values = ['+', '', '', '', '', '', '', '', '', '', '', 'extra'];
    ws.mergeCells(`C${r}:F${r}`);
    row.height = 40;
    for (let j = 1; j < COL.length; j++) {
      const c = row.getCell(j);
      c.border = borda;
      c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      if (j === 1) { c.font = { bold: true, size: 14, color: { argb: AZUL_ESC } }; continue; }
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: AZUL } };
      c.protection = { locked: false };
    }
    row.getCell(7).numFmt = '#,##0';
    row.getCell(9).numFmt = '#,##0.00##';
  }
  // Trava a folha: o fornecedor só escreve nas células amarelas e azuis (pode alargar coluna/linha, inserir linha e colar foto).
  await ws.protect(SENHA_PLANILHA, { selectLockedCells: true, selectUnlockedCells: true, formatColumns: true, formatRows: true, insertRows: true, spinCount: 1000 });
  const nome = ['Cotacao', 'BH_Cabines', rfqNum(num), ...(marcasNoNome ? [marcasNoNome.join('-')] : []), hoje()].join('_').replace(/[\\/:*?"<>|\s]+/g, '_') + '.xlsx';
  const buf = await wb.xlsx.writeBuffer();
  baixarArquivo(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), nome);
  return nome;
}
