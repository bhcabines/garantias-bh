/* ---------- Pedido de compra: da cotação fechada para um pedido por fornecedor ganhador ----------
   Cada fornecedor que ganhou peças vira um pedido na aba Pedidos (IMP-2026-001…), com o preço negociado,
   a quantidade, o código dele, o original e a foto. As peças viram produtos cadastrados.
   Peça urgente: guarda a quantidade mínima pra envio imediato (urg) e sai destacada no PDF
   ("URGENTLY - X units"). O PDF vai em inglês, pro fornecedor. */

const chaveBusca = vs => vs.map(v => String(v || '')).join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

const loadPDF = async () => {
  await carregarScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js', () => window.jspdf && window.jspdf.jsPDF);
  await carregarScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js', () => window.jspdf && window.jspdf.jsPDF.API.autoTable);
  return window.jspdf.jsPDF;
};

// Número do pedido gerado pela cotação: Order_BHC_0005_001, Order_BHC_0005_002… (recomeça em cada cotação).
// O maior já usado fica guardado na cotação (pedSeq): pedido excluído não libera o número.
const numPedido = (cotNum, seq) => 'Order_' + rfqNum(cotNum).replace('-', '_') + '_' + String(seq).padStart(3, '0');
const seqDoNum = n => { const m = String(n || '').match(/^Order_BHC_\d+_(\d+)$/); return m ? +m[1] : 0; };
const ultimoSeq = c => Math.max(N(c.pedSeq), ...S.pedidos.filter(p => p.cot === c.id).map(p => seqDoNum(p.num)));

// Pedidos gerados antes desse formato (IMP-2026-001…) ganham o número novo, uma vez só.
let renumerando = false;
function renumerarPedidosDeCotacao() {
  if (renumerando || !carregado || !servidorPronto || semAcesso) return;
  const velhos = S.pedidos.filter(p => p.cot && !/^Order_/.test(p.num || ''));
  if (!velhos.length) return;
  renumerando = true;
  try {
    [...new Set(velhos.map(p => p.cot))].forEach(cid => {
      let c = S.rfq.find(x => x.id === cid && x.tipo === 'cot'); if (!c) return;
      let seq = ultimoSeq(c);
      velhos.filter(p => p.cot === cid).sort((a, b) => String(a.num).localeCompare(String(b.num))).forEach(p => { seq++; salvar('pedidos', { ...p, num: numPedido(c.num, seq) }); });
      salvar('rfq', { ...c, pedSeq: seq });
    });
    render();
  } finally { renumerando = false; }
}

// Pedidos já gerados desta cotação (só os que ainda existem na aba Pedidos), por fornecedor.
function pedidosDaCotacao(c) {
  const r = {};
  Object.entries(c.pedidos || {}).forEach(([fid, pid]) => { if (PED(pid)) r[fid] = PED(pid); });
  return r;
}

// Peça da cotação → produto cadastrado (acha pelo produto ligado, pelo código ou cria).
function produtoDaPeca(it, cf, fotos) {
  let pr = (it.pid && P(it.pid)) || (it.cod && S.produtos.find(p => mesmoCodigo(p.sku, it.cod)));
  if (!pr) pr = salvar('produtos', { nome: it.desc || it.cod || 'Peça', sku: it.cod || '', oem: it.oem || '', codForn: cf || '', un: 'pç' });
  else if ((!pr.oem && it.oem) || (!pr.codForn && cf)) pr = salvar('produtos', { ...pr, oem: pr.oem || it.oem || '', codForn: pr.codForn || cf || '' });
  const src = fotoDaFalta(it);
  if (src && !FOTOS[pr.id]) fotos.push({ id: pr.id, foto: src });
  return pr;
}
function produtoDoExtra(e, fotos) {
  let pr = e.cod && S.produtos.find(p => mesmoCodigo(p.sku, e.cod));
  if (!pr) pr = salvar('produtos', { nome: e.desc || e.cod || e.cf || 'Peça', sku: e.cod || '', oem: e.oem || '', codForn: e.cf || '', un: 'pç' });
  const src = e.foto && FOTOS[idFotoExtra(e)];
  if (src && !FOTOS[pr.id]) fotos.push({ id: pr.id, foto: src });
  return pr;
}

function formPedidosCompra(cid) {
  const c = S.rfq.find(x => x.id === cid && x.tipo === 'cot'); if (!c) return;
  const cmp = compararCotacao(c), ja = pedidosDaCotacao(c);
  const grupos = {};
  const grupo = fid => grupos[fid] || (grupos[fid] = { fid, itens: [], extras: [] });
  cmp.linhas.forEach(l => { if (l.ganhador && !ja[l.ganhador]) grupo(l.ganhador).itens.push({ l, o: l.ofertas.find(o => o.f === l.ganhador) }); });
  cmp.extras.forEach(e => { if (!ja[e.f]) grupo(e.f).extras.push(e); });
  const gs = Object.values(grupos).sort((a, b) => b.itens.length - a.itens.length);
  if (!gs.some(g => g.itens.length || g.extras.length)) { toast(Object.keys(ja).length ? 'Os pedidos desta cotação já foram gerados' : 'Nenhuma peça com preço pra gerar pedido'); return; }
  const semPreco = cmp.linhas.filter(l => !l.ofertas.length);
  const urg = (id, q) => `<span class="pc-urg" id="urg_${esc(id)}" hidden>Qtd mínima p/ envio imediato <input class="tbl-input curto" name="uq_${esc(id)}" inputmode="decimal" aria-label="Quantidade urgente"> de ${fQ(N(q))}</span>`;
  const linhaPeca = (id, txt, q) => `<div class="pc-linha"><label class="check"><input type="checkbox" name="u_${esc(id)}"> <span>${txt}</span> <span class="pc-tag-urg">urgente</span></label>${urg(id, q)}</div>`;
  // todas as peças ganhas, pra busca das urgentes (não lista tudo: pode ter pedido com mais de 100 itens)
  const pecas = gs.flatMap(g => g.itens.map(({ l, o }) => ({ id: l.it.id, it: l.it, o, f: g.fid, txt: chaveBusca([l.it.cod, l.it.desc, l.it.oem, l.it.obs, l.it.marca, o.cf, fcurto(g.fid)]) })));
  const urgentes = new Map();   // id → peça
  modal({
    titulo: 'Pedidos de compra · ' + rfqNum(c.num), larga: true, botao: 'Gerar pedidos e baixar PDF', semFoco: true,
    html: `<p class="inteiro" style="font-size:.88rem;line-height:1.5;margin:0">Vai gerar <b>um pedido por fornecedor</b>, com os preços negociados. Cada pedido entra na aba Pedidos e sai em PDF, em inglês, pra mandar ao fornecedor.</p>
      <div class="field inteiro"><span class="rotulo">Há alguma peça com mais urgência? <span class="rot-dica">· procure a peça e diga a quantidade mínima pra envio imediato</span></span>
        <input type="search" id="pcBusca" class="busca" placeholder="Procurar peça urgente: código, descrição, original, código do fornecedor…" autocomplete="off" aria-label="Procurar peça urgente">
        <div id="pcRes" class="pc-res"></div>
        <div id="pcUrg" class="pc-urgentes"><span class="dica">Nenhuma peça urgente.</span></div>
      </div>
      <div class="field inteiro"><span class="rotulo">Pedidos que vão ser gerados</span>
      ${gs.map(g => {
        const tot = g.itens.reduce((s, x) => s + x.o.p * N(x.l.it.q), 0);
        return `<div class="pc-grupo"><div class="pc-grupo-tit"><b>${esc(fcurto(g.fid))}</b> · ${g.itens.length ? plural(g.itens.length, 'peça ganha', 'peças ganhas') : 'só itens a mais (marque o que quer comprar)'}${tot ? ' · ' + fU(tot) : ''}</div>
          ${g.extras.map(e => `<div class="pc-linha pc-extra"><label class="check"><input type="checkbox" name="x_${esc(e.id)}"> <span>Incluir no pedido: <b>${esc(e.fora ? e.cod : (e.desc || e.cf || 'item'))}</b>${N(e.q) ? ' · ' + fQ(N(e.q)) + ' un.' : ''}${N(e.p) ? ' × ' + fPreco(e.p) : ''}</span> <span class="selo-extra">item a mais</span></label>
            <div id="xi_${esc(e.id)}" hidden>${linhaPeca(e.id, 'Esta também é urgente', e.q)}</div></div>`).join('')}
        </div>`;
      }).join('')}</div>
      ${semPreco.length ? `<p class="inteiro aviso-sem-cot" style="font-size:.82rem;margin:0">Ficam de fora (ninguém cotou): ${semPreco.map(l => esc(l.it.cod || l.it.desc)).join(', ')}</p>` : ''}
      <p class="inteiro dica" style="margin:0">As peças da pré-cotação que entrarem num pedido passam pra “Resolvido”.</p>`,
    salvar: async fd => {
      const urgDe = (id, q) => {
        if (!fd['u_' + id]) return 0;
        const v = N(fd['uq_' + id]);
        if (!(v > 0)) throw new Error('Diga a quantidade mínima pra envio imediato das peças urgentes');
        if (N(q) && v > N(q)) throw new Error('A quantidade urgente não pode passar da quantidade do pedido');
        return v;
      };
      const planos = gs.map(g => ({
        g,
        itens: g.itens.map(({ l, o }) => ({ l, o, urg: urgDe(l.it.id, l.it.q) })),
        extras: g.extras.filter(e => fd['x_' + e.id]).map(e => ({ e, urg: urgDe(e.id, e.q) }))
      })).filter(pl => pl.itens.length || pl.extras.length);
      if (!planos.length) throw new Error('Nenhuma peça escolhida');
      const fotos = [], feitos = [];
      let cot = c;
      for (const pl of planos) {
        const f = F(pl.g.fid) || {};
        const itens = [
          ...pl.itens.map(({ l, o, urg }) => { const pr = produtoDaPeca(l.it, o.cf, fotos); return { produtoId: pr.id, q: N(l.it.q), preco: o.p, ii: N(pr.ii), ipi: N(pr.ipi), cf: o.cf || '', obs: l.it.obs || '', urg, linha: l.it.id }; }),
          ...pl.extras.map(({ e, urg }) => { const pr = produtoDoExtra(e, fotos); return { produtoId: pr.id, q: N(e.q), preco: N(e.p), ii: N(pr.ii), ipi: N(pr.ipi), cf: e.cf || '', obs: e.obs || '', urg, extra: 1, desc: e.desc || '' }; })
        ];
        const seq = ultimoSeq(cot) + 1;
        const ped = salvar('pedidos', { num: numPedido(c.num, seq), data: hoje(), status: 'env', datas: { env: hoje() }, incoterm: f.incoterm || 'FOB', fornecedorId: pl.g.fid, condPgto: f.condPgto || '', itens, pagamentos: [], cot: c.id, cotNum: c.num, obs: 'Gerado da cotação ' + rfqNum(c.num) });
        feitos.push(ped);
        cot = salvar('rfq', { ...cot, pedidos: { ...(cot.pedidos || {}), [pl.g.fid]: ped.id }, pedSeq: seq, efetivada: cot.efetivada || hoje() });
        pl.itens.forEach(({ l }) => { const x = S.rfq.find(r => r.id === l.it.id && r.tipo === 'falta'); if (x && situ(x) !== 'ok') salvar('rfq', { ...x, situ: 'ok' }); });
      }
      if (fotos.length && servidorPronto) salvarFotos(fotos).catch(e => { console.error(e); toast('As fotos não foram copiadas pros produtos: ' + e.message); });
      render();
      // Não baixa sozinho (o navegador só deixava salvar um): avisa e deixa um botão de PDF pra cada pedido.
      modal({
        titulo: feitos.length === 1 ? 'Pedido gerado' : feitos.length + ' pedidos gerados',
        html: `<p class="inteiro pc-gerados-msg">${feitos.length === 1 ? 'O pedido foi gerado. Salve e envie para o fornecedor.' : 'Os pedidos foram gerados. Salve e envie para os fornecedores.'}</p>
          <div class="inteiro respostas">${feitos.map(p => `<div class="resposta"><b>${esc(p.num)} · ${esc(fcurto(p.fornecedorId))}</b><span>${plural((p.itens || []).length, 'item', 'itens')} · ${fU((p.itens || []).reduce((s, i) => s + N(i.q) * N(i.preco), 0))}</span><div class="btn-row-h" style="margin-top:6px"><button type="button" class="btn bo btn-pequeno" data-a="pcPdf" data-id="${esc(p.id)}">⬇ Salvar PDF</button></div></div>`).join('')}</div>
          <p class="inteiro dica" style="margin:0">Os PDFs também ficam em “Pedidos de compra gerados”, na cotação, e dentro de cada pedido.</p>`
      });
      return false;   // a janela do aviso já está aberta no lugar desta
    }
  });
  const form = $('#mform'), busca = $('#pcBusca'), res = $('#pcRes'), lista = $('#pcUrg');
  const rotulo = x => `<b>${esc(x.it.cod || '—')}</b> ${esc(x.it.desc || '')}<small>${esc(fcurto(x.f))} · ${fQ(N(x.it.q))} un. × ${fPreco(x.o.p)}${x.o.cf ? ' · cód. forn. ' + esc(x.o.cf) : ''}${x.it.oem ? ' · original ' + esc(x.it.oem) : ''}</small>`;
  const achados = () => { const t = chaveBusca([busca.value]).split(' ').filter(Boolean); return t.length ? pecas.filter(x => !urgentes.has(x.id) && t.every(k => x.txt.includes(k))) : []; };
  const mostrarRes = () => {
    const a = achados(), t = busca.value.trim();
    res.innerHTML = !t ? '' : a.length ? a.slice(0, 8).map(x => `<button type="button" class="pc-achado" data-pcadd="${esc(x.id)}"><span>${rotulo(x)}</span><span class="pc-tag-urg">+ urgente</span></button>`).join('') + (a.length > 8 ? `<span class="dica">e mais ${a.length - 8}… escreva mais pra filtrar</span>` : '')
      : '<span class="dica">Nenhuma peça com esse texto (ou já está nas urgentes).</span>';
  };
  const mostrarUrg = () => {
    const vals = {}; lista.querySelectorAll('input[name^="uq_"]').forEach(i => { vals[i.name] = i.value; });
    lista.innerHTML = urgentes.size ? [...urgentes.values()].map(x => `<div class="pc-urg-item"><input type="hidden" name="u_${esc(x.id)}" value="1"><span class="pc-urg-txt">${rotulo(x)}</span>
        <label class="pc-urg">Qtd mínima p/ envio imediato <input class="tbl-input curto" name="uq_${esc(x.id)}" inputmode="decimal" value="${esc(vals['uq_' + x.id] || '')}" aria-label="Quantidade urgente de ${esc(x.it.cod || '')}"> de ${fQ(N(x.it.q))}</label>
        <button type="button" class="icon-btn" data-pcdel="${esc(x.id)}" title="Tirar das urgentes" aria-label="Tirar das urgentes">✕</button></div>`).join('')
      : '<span class="dica">Nenhuma peça urgente.</span>';
  };
  const adicionar = id => { const x = pecas.find(p => p.id === id); if (!x) return; urgentes.set(id, x); busca.value = ''; mostrarRes(); mostrarUrg(); const q = lista.querySelector('[name="uq_' + CSS.escape(id) + '"]'); if (q) q.focus(); };
  busca.addEventListener('input', mostrarRes);
  // Enter na busca não envia o formulário: se só uma peça bate, ela já entra nas urgentes
  busca.addEventListener('keydown', e => { if (e.key !== 'Enter') return; e.preventDefault(); const a = achados(); if (a.length === 1) adicionar(a[0].id); });
  lista.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.name && e.target.name.startsWith('uq_')) { e.preventDefault(); busca.focus(); } });
  form.addEventListener('click', e => {
    const a = e.target.closest('[data-pcadd]'), d = e.target.closest('[data-pcdel]');
    if (a) adicionar(a.dataset.pcadd);
    if (d) { urgentes.delete(d.dataset.pcdel); mostrarUrg(); mostrarRes(); }
  });
  setTimeout(() => busca.focus(), 30);
  // itens a mais: marcar "incluir" mostra a opção de urgência dele
  form.addEventListener('change', e => {
    const n = e.target.name || '';
    if (n.startsWith('u_')) { const s = $('#urg_' + CSS.escape(n.slice(2))); if (s) { s.hidden = !e.target.checked; if (e.target.checked) s.querySelector('input').focus(); } }
    if (n.startsWith('x_')) { const s = $('#xi_' + CSS.escape(n.slice(2))); if (s) s.hidden = !e.target.checked; }
  });
}

/* ---------- PDF do pedido de compra (em inglês) ---------- */

const fUSD = v => 'USD ' + N(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const fQen = v => N(v).toLocaleString('en-US', { maximumFractionDigits: 2 });

async function montarPedidoCompra(p) {
  const jsPDF = await loadPDF();
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const W = doc.internal.pageSize.getWidth(), M = 12;
  const f = F(p.fornecedorId) || {};
  const UP = v => String(v || '').toUpperCase();
  const linhas = (p.itens || []).map(i => ({ i, pr: P(i.produtoId) || {}, foto: FOTOS[i.produtoId] || '' }));
  for (const x of linhas) if (x.foto) x.tam = (await tamanhoImagem(x.foto)) || { w: 1, h: 1 };

  // Cabeçalho
  doc.setFont('helvetica', 'bold'); doc.setFontSize(20); doc.setTextColor(234, 91, 12);
  doc.text('PURCHASE ORDER', M, 18);
  doc.setFontSize(13); doc.text('PO No.: ' + p.num, W - M, 16, { align: 'right' });
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(60, 60, 60);
  doc.text('Date: ' + fD(p.data || hoje()), W - M, 22, { align: 'right' });
  if (p.cotNum) doc.text('Quotation ref.: ' + rfqNum(p.cotNum), W - M, 27, { align: 'right' });
  const caixa = (x, w, rot, l1, l2) => {
    doc.setDrawColor(214, 211, 206); doc.setLineWidth(0.3); doc.roundedRect(x, 32, w, 20, 2, 2);
    doc.setFontSize(8); doc.setTextColor(140, 140, 140); doc.setFont('helvetica', 'bold'); doc.text(rot, x + 4, 38);
    doc.setFontSize(12); doc.setTextColor(26, 26, 26); doc.text(l1, x + 4, 44.5, { maxWidth: w - 8 });
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(80, 80, 80); if (l2) doc.text(l2, x + 4, 49.5, { maxWidth: w - 8 });
  };
  const meia = (W - 2 * M - 6) / 2;
  caixa(M, meia, 'SUPPLIER', f.nome || f.apelido || '—', [f.contato && 'Attn.: ' + f.contato, f.pais].filter(Boolean).join('   ·   '));
  caixa(M + meia + 6, meia, 'BUYER', 'BH Cabines', 'Brazil');

  // Tabela de itens
  const temUrg = linhas.some(x => N(x.i.urg) > 0);
  doc.autoTable({
    startY: 57, margin: { left: M, right: M, bottom: 14 },
    head: [['No.', 'Photo', 'Our part code', 'OEM / Original code', 'Your part code', 'Qty', 'Unit price', 'Total', 'Remarks']],
    body: linhas.map((x, k) => {
      const { i, pr } = x;
      const obs = [N(i.urg) > 0 ? `URGENTLY - ${fQen(i.urg)} ${N(i.urg) === 1 ? 'unit' : 'units'}` : '', i.extra ? 'ADDITIONAL ITEM' : '', UP(i.obs)].filter(Boolean).join('\n');
      return [k + 1, '', i.extra ? (UP(pr.sku) || '—') : UP(pr.sku), i.extra ? UP(i.desc || pr.oem || pr.nome) : UP(pr.oem), UP(i.cf || pr.codForn), fQen(i.q), fUSD(i.preco), fUSD(N(i.q) * N(i.preco)), obs];
    }),
    theme: 'grid',
    styles: { font: 'helvetica', fontSize: 8.5, halign: 'center', valign: 'middle', cellPadding: 1.6, lineColor: [214, 211, 206], lineWidth: 0.2, textColor: [30, 30, 30] },
    headStyles: { fillColor: [234, 91, 12], textColor: 255, fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: 9 }, 1: { cellWidth: 22, minCellHeight: 18 }, 2: { cellWidth: 28, fontStyle: 'bold' }, 3: { cellWidth: 38 }, 4: { cellWidth: 30 }, 5: { cellWidth: 16 }, 6: { cellWidth: 26 }, 7: { cellWidth: 28, fontStyle: 'bold' }, 8: { cellWidth: 'auto' } },
    didParseCell: d => {
      if (d.section !== 'body') return;
      const x = linhas[d.row.index];
      if (x.i.extra) d.cell.styles.fillColor = [239, 246, 255];
      if (d.column.index === 8 && N(x.i.urg) > 0) { d.cell.styles.fillColor = [254, 215, 170]; d.cell.styles.textColor = [185, 28, 28]; d.cell.styles.fontStyle = 'bold'; }
    },
    didDrawCell: d => {
      if (d.section !== 'body' || d.column.index !== 1) return;
      const x = linhas[d.row.index]; if (!x.foto) return;
      const bw = d.cell.width - 2, bh = d.cell.height - 2, k = Math.min(bw / x.tam.w, bh / x.tam.h);
      const w = x.tam.w * k, h = x.tam.h * k;
      try { doc.addImage(x.foto, /^data:image\/png/.test(x.foto) ? 'PNG' : 'JPEG', d.cell.x + (d.cell.width - w) / 2, d.cell.y + (d.cell.height - h) / 2, w, h); } catch (e) { console.error(e); }
    }
  });

  // Totais e condições
  let y = doc.lastAutoTable.finalY + 7;
  if (y > doc.internal.pageSize.getHeight() - 40) { doc.addPage(); y = 20; }
  const total = (p.itens || []).reduce((s, i) => s + N(i.q) * N(i.preco), 0);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(26, 26, 26);
  doc.text('TOTAL ' + (p.incoterm || '') + ': ' + fUSD(total), W - M, y, { align: 'right' });
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(80, 80, 80);
  doc.text(`${linhas.length} ${linhas.length === 1 ? 'item' : 'items'}  ·  total quantity ${fQen((p.itens || []).reduce((s, i) => s + N(i.q), 0))}`, W - M, y + 5, { align: 'right' });
  const cond = [p.incoterm && 'Incoterm: ' + p.incoterm, p.condPgto && 'Payment terms: ' + p.condPgto].filter(Boolean);
  cond.forEach((t, k) => doc.text(t, M, y + k * 5));
  y += Math.max(12, cond.length * 5 + 4);
  if (temUrg) {
    doc.setFillColor(254, 215, 170); doc.setDrawColor(234, 88, 12); doc.roundedRect(M, y - 4, W - 2 * M, 9, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold'); doc.setTextColor(185, 28, 28);
    doc.text('URGENT: the items marked "URGENTLY" must be shipped immediately (at least the quantity shown), before the rest of the order.', M + 3, y + 1.8);
    y += 11;
  }
  doc.setFont('helvetica', 'normal'); doc.setTextColor(60, 60, 60);
  doc.text('Please confirm this purchase order (quantities, prices and shipping date) by replying to us. Thank you!', M, y);

  // Rodapé
  const n = doc.getNumberOfPages();
  for (let k = 1; k <= n; k++) {
    doc.setPage(k); doc.setFontSize(8); doc.setTextColor(150, 150, 150);
    doc.text(`BH Cabines  ·  Purchase order ${p.num}  ·  page ${k} of ${n}`, W / 2, doc.internal.pageSize.getHeight() - 6, { align: 'center' });
  }
  // Order_BHC-0001_Ningbo_Auto_Parts_Co_Ltd.pdf (pedido sem cotação: usa o número do pedido)
  const limpo = v => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9-]+/g, '_').replace(/^_+|_+$/g, '');
  // Order_BHC_0005_001_Ningbo_Auto_Parts_Co_Ltd.pdf (pedido feito à mão: Order_IMP-2026-001_…)
  const nome = [/^Order_/.test(p.num || '') ? limpo(p.num) : 'Order_' + limpo(p.num), limpo(f.nome || f.apelido) || 'Supplier'].join('_') + '.pdf';
  return { doc, nome };
}
async function baixarPedidoCompra(p) {
  const { doc, nome } = await montarPedidoCompra(p);
  baixarArquivo(doc.output('blob'), nome);
  return nome;
}
// Abre o PDF numa aba nova, só pra ver (sem baixar). A aba é aberta já no clique, senão o navegador bloqueia.
async function verPedidoCompra(p) {
  const w = window.open('', '_blank');
  if (w) { try { w.document.title = p.num; w.document.body.innerHTML = '<p style="font:16px sans-serif;padding:24px;color:#666">Montando o pedido ' + esc(p.num) + '…</p>'; } catch (e) { /* outra origem */ } }
  try {
    const { doc } = await montarPedidoCompra(p);
    const url = URL.createObjectURL(doc.output('blob'));
    if (w && !w.closed) w.location.href = url; else window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 120000);
  } catch (e) { if (w && !w.closed) w.close(); throw e; }
}

const A_COMPRA = {
  pcGerar: id => formPedidosCompra(id),
  pcVer: async id => { const p = PED(id); if (!p) return; try { await verPedidoCompra(p); } catch (e) { console.error(e); toast('Não consegui abrir o PDF: ' + e.message); } },
  pcPdf: async id => { const p = PED(id); if (!p) return; toast('Montando o PDF…'); try { const n = await baixarPedidoCompra(p); toast('Baixado: ' + n); } catch (e) { console.error(e); toast('Não consegui gerar o PDF: ' + e.message); } }
};
