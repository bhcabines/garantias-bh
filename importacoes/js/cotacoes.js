/* ---------- Cotações: número da cotação, respostas dos fornecedores e comparação de preços ----------
   Tudo fica na coleção rfq (a mesma da pré-cotação), sem mexer no servidor:
     tipo 'cot'  → uma planilha gerada na pré-cotação:
                   { num, criado, ts, marcas, itens:[{id, cod, marca, oem, obs, desc, q, pid}], escolha:{itemId: fornecedorId} }
     tipo 'resp' → a planilha que um fornecedor devolveu preenchida:
                   { cot, f, empresa, vendedor, arquivo, recebido, ts, itens:{itemId:{cf, p, pz, obs}} }
   O id de cada item é o id da linha da pré-cotação (vai escondido na coluna "ref" da planilha). */

const COTS = () => S.rfq.filter(x => x.tipo === 'cot').sort((a, b) => (b.num || 0) - (a.num || 0));
const RESPS = cid => S.rfq.filter(x => x.tipo === 'resp' && x.cot === cid);
const rfqNum = n => 'BHC-' + String(N(n)).padStart(4, '0');   // número da cotação: BHC-0001, BHC-0002…
// O maior número já usado fica guardado à parte: excluir uma cotação não libera o número dela
// (uma planilha antiga devolvida pelo fornecedor nunca cai numa cotação nova com o mesmo número).
const SEQ_COT = 'seq_cotacao';
const proxNumCotacao = () => COTS().reduce((m, c) => Math.max(m, N(c.num)), N((S.rfq.find(x => x.id === SEQ_COT) || {}).n)) + 1;
function firmarNumero(num) {
  const a = S.rfq.find(x => x.id === SEQ_COT);
  if (!a || N(a.n) < N(num)) salvar('rfq', { id: SEQ_COT, tipo: 'seq', n: N(num) });
}
const fPreco = p => 'US$ ' + N(p).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 });

function novaCotacao(linhas, marcas) {
  return salvar('rfq', {
    tipo: 'cot', num: proxNumCotacao(), criado: hoje(), ts: Date.now(), marcas: marcas || [], escolha: {},
    itens: linhas.map(x => ({ id: x.id, cod: x.cod || '', marca: marcaDe(x), oem: x.oem || '', obs: x.obs || '', desc: x.desc || '', q: x.q, pid: x.pid || '' }))
  });
}

// Linhas da pré-cotação ligadas a esta cotação (a linha guarda o número da última cotação em que entrou).
const linhasDaCotacao = c => FALTAS().filter(x => N(x.rfq) === N(c.num));

// Ao excluir uma cotação: cada linha ligada a ela sai da cotação. Se a peça ainda está em outra
// cotação, passa a apontar pra mais nova delas; se não, volta pra "A cotar" e perde os envios registrados.
function desvincularCotacao(c) {
  const outras = COTS().filter(o => o.id !== c.id);
  linhasDaCotacao(c).forEach(x => {
    const ant = outras.find(o => (o.itens || []).some(it => it.id === x.id));
    const novo = { ...x };
    if (ant) {
      novo.rfq = ant.num;
      novo.envios = (x.envios || []).filter(e => N(e.c) === N(ant.num));
    } else {
      delete novo.rfq;
      novo.envios = [];
      if (situ(x) !== 'ok') novo.situ = 'cotar';
    }
    salvar('rfq', novo);
  });
}

/* ---------- Nome da empresa → fornecedor cadastrado (sem criar duplicado) ---------- */

// Tira acento, pontuação, espaços e a forma jurídica (Co., Ltd., Inc.…): "Danyang Auto-Parts Co.,Ltd" e "DANYANG AUTOPARTS" dão a mesma chave.
const LEGAIS = new Set(['co', 'ltd', 'limited', 'company', 'inc', 'incorporated', 'corp', 'corporation', 'llc', 'plc', 'gmbh', 'sa', 'ltda', 'eireli', 'me', 'epp', 'the']);
function chaveEmpresa(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/[^a-z0-9\u3400-\u9fff]+/g, ' ').trim()
    .split(' ').filter(t => t && !LEGAIS.has(t)).join('');
}
const chavesForn = f => [f.nome, f.apelido, ...(f.aliases || [])].map(chaveEmpresa).filter(Boolean);
function distancia(a, b) {
  let ant = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const at = [i];
    for (let j = 1; j <= b.length; j++) at[j] = Math.min(ant[j] + 1, at[j - 1] + 1, ant[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    ant = at;
  }
  return ant[b.length];
}
function parecido(a, b) {   // 0 a 1
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (Math.min(a.length, b.length) >= 4 && (a.includes(b) || b.includes(a))) return 0.9;
  return 1 - distancia(a, b) / Math.max(a.length, b.length);
}
function acharFornecedor(nome) {
  const k = chaveEmpresa(nome);
  if (!k) return { exato: null, parecidos: [] };
  const exato = S.fornecedores.find(f => chavesForn(f).includes(k)) || null;
  const parecidos = S.fornecedores.map(f => ({ f, s: Math.max(0, ...chavesForn(f).map(c => parecido(k, c))) }))
    .filter(x => x.s >= 0.6).sort((a, b) => b.s - a.s);
  return { exato, parecidos };
}
const limparNome = s => String(s || '').replace(/\s+/g, ' ').trim();

// Pergunta de qual fornecedor é a planilha. Devolve o id (ou null se cancelar).
function escolherFornecedor(empresa, vendedor, rotulo) {
  return new Promise(resolve => {
    let escolhido = null, avisou = '';
    const nome = limparNome(empresa);
    const sug = acharFornecedor(nome).parecidos.slice(0, 3);
    const outros = S.fornecedores.filter(f => !sug.some(s => s.f.id === f.id)).sort((a, b) => String(a.apelido || a.nome).localeCompare(String(b.apelido || b.nome), 'pt-BR'));
    modal({
      titulo: 'De qual fornecedor é essa planilha?',
      html: `<p class="inteiro" style="font-size:.88rem;line-height:1.5">Planilha <b>${esc(rotulo)}</b> preenchida com a empresa <b>${esc(nome || '(em branco)')}</b>${vendedor ? ' · vendedor <b>' + esc(limparNome(vendedor)) + '</b>' : ''}.<br>${nome ? 'Esse nome não está no cadastro de fornecedores.' : 'O fornecedor não escreveu o nome da empresa.'}</p>
        <div class="inteiro opcoes-forn">
          ${sug.map((s, i) => `<label class="check"><input type="radio" name="qual" value="${esc(s.f.id)}" ${i === 0 ? 'checked' : ''}> É o <b>${esc(s.f.apelido || s.f.nome)}</b> <span class="filtro-n">${esc(s.f.nome || '')}</span></label>`).join('')}
          ${outros.length ? `<label class="check"><input type="radio" name="qual" value="_outro"> Outro já cadastrado: <select name="outro" id="f_outro"><option value="">escolha…</option>${outros.map(f => `<option value="${esc(f.id)}">${esc(f.apelido || f.nome)}${f.apelido && f.nome ? ' — ' + esc(f.nome) : ''}</option>`).join('')}</select></label>` : ''}
          <label class="check"><input type="radio" name="qual" value="_novo" ${sug.length ? '' : 'checked'}> Cadastrar fornecedor novo</label>
        </div>
        <div class="inteiro novo-forn" id="novoForn">${campos([
          { k: 'nome', l: 'Empresa', v: nome }, { k: 'apelido', l: 'Apelido (interno)', h: 'Como vocês chamam esse fornecedor aqui' },
          { k: 'contato', l: 'Vendedor / contato', v: limparNome(vendedor) }, { k: 'pais', l: 'País', v: 'China' }
        ], {})}</div>`,
      botao: 'Confirmar',
      semFoco: true,
      salvar: async fd => {
        if (fd.qual === '_outro') { if (!fd.outro) throw new Error('Escolha o fornecedor na lista'); escolhido = fd.outro; return; }
        if (fd.qual !== '_novo') { if (!F(fd.qual)) throw new Error('Escolha uma opção'); escolhido = fd.qual; return; }
        const n = limparNome(fd.nome), ap = limparNome(fd.apelido);
        if (!n) throw new Error('Escreva o nome da empresa');
        if (!ap) throw new Error('Escreva o apelido (como vocês chamam esse fornecedor)');
        const kn = chaveEmpresa(n), ka = chaveEmpresa(ap);
        const igual = S.fornecedores.find(f => chavesForn(f).some(c => c === kn || c === ka));
        if (igual) throw new Error(`Esse fornecedor já está cadastrado: ${igual.apelido || igual.nome}. Escolha ele em vez de cadastrar de novo.`);
        const quase = S.fornecedores.map(f => ({ f, s: Math.max(0, ...chavesForn(f).map(c => Math.max(parecido(kn, c), parecido(ka, c)))) })).filter(x => x.s >= 0.85).sort((a, b) => b.s - a.s)[0];
        if (quase && avisou !== kn + '|' + ka) {
          avisou = kn + '|' + ka;
          throw new Error(`Parece com ${quase.f.apelido || quase.f.nome} (${quase.f.nome}), que já está cadastrado. Se for mesmo outra empresa, clique em Confirmar de novo.`);
        }
        escolhido = salvar('fornecedores', { nome: n, apelido: ap, contato: limparNome(fd.contato), pais: limparNome(fd.pais) || 'China', aliases: [] }).id;
      }
    });
    aoFecharModal = () => resolve(escolhido);
    const form = $('#mform');
    const mostrar = () => { const q = form.querySelector('[name="qual"]:checked'); $('#novoForn').hidden = !q || q.value !== '_novo'; };
    form.addEventListener('change', e => {
      if (e.target.name === 'outro' && e.target.value) form.querySelector('[name="qual"][value="_outro"]').checked = true;
      mostrar();
    });
    mostrar();
  });
}

// Guarda o nome que o fornecedor escreveu, pra reconhecer sozinho da próxima vez.
function lembrarEmpresa(fid, empresa, vendedor) {
  const f = F(fid); if (!f) return;
  const nome = limparNome(empresa), novo = { ...f };
  let mudou = false;
  if (nome && !chavesForn(f).includes(chaveEmpresa(nome))) { novo.aliases = [...(f.aliases || []), nome]; mudou = true; }
  if (!f.contato && limparNome(vendedor)) { novo.contato = limparNome(vendedor); mudou = true; }
  if (mudou) salvar('fornecedores', novo);
}

/* ---------- Ler a planilha devolvida ---------- */

async function lerRespostaCotacao(file) {
  const X = await loadXLSX();
  const buf = await file.arrayBuffer();
  const wb = X.read(buf, { type: 'array' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const off = ws['!ref'] ? X.utils.decode_range(ws['!ref']).s.r : 0;   // linha da planilha = índice + off + 1
  const aoa = X.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
  const txt = v => limparNome(v);
  const depois = (row, j) => { for (let k = j + 1; k < row.length; k++) if (txt(row[k])) return txt(row[k]); return ''; };
  const preco = v => { const p = typeof v === 'number' ? v : N(v); return p > 0 ? p : 0; };
  let num = 0, empresa = '', vendedor = '', h = -1;
  for (let r = 0; r < Math.min(aoa.length, 12); r++) {
    const row = aoa[r] || [];
    row.forEach((c, j) => {
      const t = txt(c);
      const m = t.match(/BHC[-\s]*0*(\d+)/i); if (m && !num) num = +m[1];
      if (/^(your\s+)?company(\s+name)?\s*:?$/i.test(t)) empresa = depois(row, j);
      if (/^sales\s*person(\s+name)?\s*:?$/i.test(t)) vendedor = depois(row, j);
    });
    if (h < 0 && row.some(c => /^our part code$/i.test(txt(c))) && row.some(c => /^unit price/i.test(txt(c)))) h = r;   // cabeçalho da tabela (não a frase de instrução)
  }
  if (h < 0) throw new Error('não achei o cabeçalho da tabela (Our part code / Unit price)');
  const colDe = (cab, re) => cab.findIndex(c => re.test(c));
  const cab = aoa[h].map(txt), col = re => colDe(cab, re);
  const cRef = col(/^ref$/i), cCod = col(/^our part code$/i), cOem = col(/^oem/i), cQ = col(/^qty/i), cCf = col(/^your part code$/i), cP = col(/^unit price/i), cPz = col(/^lead time/i), cObs = col(/^remarks/i);
  // a área azul de itens a mais começa na faixa "ADDITIONAL ITEMS"
  let fimPecas = aoa.length;
  for (let r = h + 1; r < aoa.length; r++) if (/^additional items/i.test(txt((aoa[r] || [])[0]))) { fimPecas = r; break; }
  const linhas = [];
  for (let r = h + 1; r < fimPecas; r++) {
    const row = aoa[r] || [], v = c => (c >= 0 ? row[c] : '');
    const ref = txt(v(cRef)), cod = txt(v(cCod));
    if (!ref && !cod) continue;   // faixa de marca ou linha vazia
    if (typeof v(0) !== 'number' && !/^\d+$/.test(txt(v(0))) && !ref) continue;   // só linhas de peça (No. 1, 2, 3…)
    linhas.push({ ref, cod, oem: txt(v(cOem)), q: N(v(cQ)), cf: txt(v(cCf)), p: preco(v(cP)), pz: txt(v(cPz)), obs: txt(v(cObs)) });
  }
  const extras = [];
  if (fimPecas < aoa.length) {
    let hx = -1;
    for (let r = fimPecas + 1; r < Math.min(aoa.length, fimPecas + 4); r++) if ((aoa[r] || []).some(c => /description/i.test(txt(c)))) { hx = r; break; }
    if (hx > 0) {
      const cx = aoa[hx].map(txt), xc = re => colDe(cx, re);
      const xD = xc(/description/i), xQ = xc(/^qty/i), xCf = xc(/^your part code$/i), xP = xc(/^unit price/i), xPz = xc(/^lead time/i), xObs = xc(/^remarks/i);
      for (let r = hx + 1; r < aoa.length; r++) {
        const row = aoa[r] || [], v = c => (c >= 0 ? row[c] : '');
        const desc = row.slice(xD, xQ > xD ? xQ : xD + 1).map(txt).filter(Boolean).join(' ');
        const e = { linha: r + off, desc, q: N(v(xQ)), cf: txt(v(xCf)), p: preco(v(xP)), pz: txt(v(xPz)), obs: txt(v(xObs)) };
        if (e.desc || e.cf || e.p || e.q || e.obs) extras.push(e);
      }
    }
  }
  if (extras.length) await fotosDosExtras(buf, extras);
  return { num, empresa: limparNome(empresa), vendedor: limparNome(vendedor), linhas, extras };
}

// Fotos que o fornecedor colou na área azul: cada imagem vai pra linha onde está o meio dela.
async function fotosDosExtras(buf, extras) {
  try {
    const EJ = await loadExcelJS();
    const wb = new EJ.Workbook(); await wb.xlsx.load(buf);
    const ws = wb.worksheets[0];
    for (const im of ws.getImages()) {
      const tl = im.range && im.range.tl; if (!tl) continue;
      const br = im.range.br, meio = br ? Math.floor((tl.nativeRow + br.nativeRow + (br.nativeRowOff > 0 ? 1 : 0)) / 2) : tl.nativeRow;
      const e = extras.find(x => x.linha === meio && !x.foto) || extras.find(x => x.linha === tl.nativeRow && !x.foto);
      if (!e) continue;
      const m = wb.getImage(im.imageId); if (!m || !m.buffer) continue;
      const ext = String(m.extension || '').toLowerCase();
      if (!['png', 'jpeg', 'jpg', 'gif'].includes(ext)) continue;
      try { e.foto = await reduzirFoto(new Blob([m.buffer], { type: 'image/' + (ext === 'jpg' ? 'jpeg' : ext) }), 320); } catch (err) { console.error(err); }
    }
  } catch (err) { console.error(err); }
}

// Quantas linhas da planilha batem com cada cotação (pelo ref escondido ou pelo nosso código).
const batemCom = (cot, linhas) => linhas.filter(l => cot.itens.some(i => i.id === l.ref || (l.cod && mesmoCodigo(i.cod, l.cod)))).length;

// A planilha diz um número que não existe (cotação excluída e refeita, por exemplo): pergunta em qual ela entra.
function escolherCotacao(r, arquivo) {
  return new Promise(resolve => {
    let escolhido = null;
    const ops = COTS().map(c => ({ c, n: batemCom(c, r.linhas) })).sort((a, b) => b.n - a.n || N(b.c.num) - N(a.c.num));
    const marcar = ops[0] && ops[0].n ? ops[0].c.id : '';
    modal({
      titulo: 'Em qual cotação esta planilha entra?', botao: 'Ler nesta cotação', semFoco: true,
      html: `<p class="inteiro" style="font-size:.88rem;line-height:1.5;margin:0"><b>${esc(arquivo)}</b>${r.empresa ? ' · ' + esc(r.empresa) : ''}<br>
        ${r.num ? `A planilha diz <b>${rfqNum(r.num)}</b>, que não existe mais aqui (foi excluída).` : 'A planilha não tem o número da cotação (BHC-…).'} Indique a cotação certa: o fornecedor não precisa refazer nada.</p>
        <div class="field inteiro"><span class="rotulo">Cotação</span><div class="opcoes-forn">${ops.map(o => `<label class="check"><input type="radio" name="cot" value="${esc(o.c.id)}" ${o.c.id === marcar ? 'checked' : ''}> <span><b>${rfqNum(o.c.num)}</b> · ${fD(o.c.criado)} · ${plural(o.c.itens.length, 'peça', 'peças')}</span> <span class="filtro-n">${o.n ? plural(o.n, 'peça bate', 'peças batem') + ' com a planilha' : 'nenhuma peça bate'}</span></label>`).join('')}</div></div>`,
      salvar: async fd => { if (!fd.cot) { toast('Escolha a cotação'); return false; } escolhido = fd.cot; }
    });
    aoFecharModal = () => resolve(escolhido);
  });
}

const idFotoExtra = e => 'ex_' + e.id;
function apagarFotosResp(r) {
  const ls = (r && r.extras || []).filter(e => e.foto).map(e => ({ id: idFotoExtra(e), foto: '' }));
  if (ls.length && servidorPronto) salvarFotos(ls).catch(() => {});
}

async function subirRespostas(files) {
  const lista = [...files].filter(f => /\.xlsx?$/i.test(f.name));
  if (!lista.length) { toast('Escolha a planilha (.xlsx) que o fornecedor devolveu'); return; }
  const lidas = new Set();
  for (const file of lista) {
    try {
      const r = await lerRespostaCotacao(file);
      let cot = r.num && COTS().find(c => N(c.num) === r.num);
      if (!cot) {
        if (!COTS().length) throw new Error(`${r.num ? 'a cotação ' + rfqNum(r.num) + ' não existe mais e ' : ''}não há nenhuma cotação aqui pra receber a planilha. Gere a planilha na Pré-cotação primeiro.`);
        const cid = await escolherCotacao(r, file.name);
        cot = cid && COTS().find(c => c.id === cid);
        if (!cot) { toast(file.name + ': não foi lida (cancelado)'); continue; }
      }
      const itens = {}, extras = [];
      r.linhas.forEach(l => {
        const it = cot.itens.find(i => i.id === l.ref) || (l.cod && cot.itens.find(i => mesmoCodigo(i.cod, l.cod)));
        if (it) { if (l.p > 0 || l.cf || l.pz || l.obs) itens[it.id] = { cf: l.cf, p: l.p, pz: l.pz, obs: l.obs }; }
        else if (l.p > 0) extras.push({ id: uid(), fora: 1, cod: l.cod, oem: l.oem, desc: '', q: l.q, cf: l.cf, p: l.p, pz: l.pz, obs: l.obs });   // peça nossa que não está nesta cotação
      });
      const fotos = [];
      r.extras.forEach(e => { const x = { id: uid(), desc: e.desc, q: e.q, cf: e.cf, p: e.p, pz: e.pz, obs: e.obs }; if (e.foto) { x.foto = 1; fotos.push({ id: idFotoExtra(x), foto: e.foto }); } extras.push(x); });
      const nPrecos = Object.values(itens).filter(i => i.p > 0).length;
      if (!nPrecos && !extras.length) throw new Error('nenhum preço preenchido na coluna “Unit price”');
      const achou = acharFornecedor(r.empresa).exato;
      const fid = achou ? achou.id : await escolherFornecedor(r.empresa, r.vendedor, rfqNum(cot.num) + ' · ' + file.name);
      if (!fid) { toast(file.name + ': não foi lida (cancelado)'); continue; }
      lembrarEmpresa(fid, r.empresa, r.vendedor);
      const ant = RESPS(cot.id).find(x => x.f === fid);
      if (ant) apagarFotosResp(ant);
      salvar('rfq', { ...(ant ? { id: ant.id } : {}), tipo: 'resp', cot: cot.id, f: fid, empresa: r.empresa, vendedor: r.vendedor, arquivo: file.name, recebido: hoje(), ts: Date.now(), itens, extras, ...(r.num && N(r.num) !== N(cot.num) ? { numPlanilha: r.num } : {}) });
      if (fotos.length && servidorPronto) salvarFotos(fotos).catch(e => { console.error(e); toast('As fotos dos itens a mais não foram salvas: ' + e.message); });
      UI.cot = cot.id; lidas.add(cot.id);
      toast(`${fcurto(fid)}: ${plural(nPrecos, 'preço lido', 'preços lidos')} na ${rfqNum(cot.num)}${extras.length ? ' + ' + plural(extras.length, 'item a mais', 'itens a mais') : ''}${ant ? ' (trocou a planilha anterior dele)' : ''}`);
    } catch (e) { console.error(e); toast(file.name + ': ' + e.message); }
    render();
  }
  avisarSemCotacao([...lidas]);
}

// Depois de subir: peças que nenhum fornecedor cotou (em branco ou 0,00) → aviso pra procurar outro fornecedor.
function avisarSemCotacao(cids) {
  const grupos = cids.map(id => S.rfq.find(x => x.id === id)).filter(Boolean).map(c => ({ c, faltam: compararCotacao(c).linhas.filter(l => !l.ofertas.length) })).filter(g => g.faltam.length);
  if (!grupos.length) return;
  modal({
    titulo: 'Atenção',
    html: `<p class="inteiro aviso-sem-cot"><b>Há itens que nenhum fornecedor cotou. Verifique!</b></p>
      ${grupos.map(g => `<div class="inteiro"><span class="rotulo">${rfqNum(g.c.num)} · ${plural(g.faltam.length, 'peça sem preço', 'peças sem preço')}</span><ul class="lista-sem-cot">${g.faltam.map(l => `<li><b>${esc(l.it.cod || '—')}</b> ${esc(l.it.desc || '')}${l.it.marca ? ' · ' + esc(l.it.marca) : ''}</li>`).join('')}</ul></div>`).join('')}
      <p class="inteiro dica" style="margin:0">Ficam destacadas em vermelho na comparação, pra procurar outros fornecedores.</p>`
  });
}

/* ---------- Comparação ---------- */

function compararCotacao(cot) {
  const resps = RESPS(cot.id).sort((a, b) => fcurto(a.f).localeCompare(fcurto(b.f), 'pt-BR'));
  const linhas = cot.itens.map(it => {
    const ofertas = resps.map(r => {
      const o = r.itens && r.itens[it.id]; if (!o) return null;
      const p0 = N(o.p), neg = N(o.pn) > 0 && N(o.pn) !== p0, p = neg ? N(o.pn) : p0;
      return p > 0 ? { f: r.f, p, p0, neg, pz: o.pz || '', cf: o.cf || '', obs: o.obs || '' } : null;
    }).filter(Boolean);
    const min = ofertas.length ? Math.min(...ofertas.map(o => o.p)) : 0;
    const baratos = ofertas.filter(o => o.p === min).map(o => o.f);
    const marcado = cot.escolha && cot.escolha[it.id];
    const ganhador = ofertas.some(o => o.f === marcado) ? marcado : (baratos[0] || '');
    const oferta = ofertas.find(o => o.f === ganhador);
    const economia = oferta && oferta.neg && oferta.p0 > oferta.p ? (oferta.p0 - oferta.p) * N(it.q) : 0;
    return { it, ofertas, min, baratos, ganhador, manual: !!ganhador && !baratos.includes(ganhador), total: oferta ? oferta.p * N(it.q) : 0, economia };
  });
  const porForn = {};
  linhas.forEach(l => { if (!l.ganhador) return; const g = porForn[l.ganhador] || (porForn[l.ganhador] = { n: 0, total: 0 }); g.n++; g.total += l.total; });
  const extras = resps.flatMap(r => (r.extras || []).map(e => ({ ...e, f: r.f, total: N(e.p) * N(e.q) })));
  extras.forEach(e => { const g = porForn[e.f] || (porForn[e.f] = { n: 0, total: 0 }); g.nx = (g.nx || 0) + 1; g.totalx = (g.totalx || 0) + e.total; });
  return { resps, linhas, porForn, extras, totalExtras: extras.reduce((s, e) => s + e.total, 0), total: linhas.reduce((s, l) => s + l.total, 0), economia: linhas.reduce((s, l) => s + l.economia, 0), semPreco: linhas.filter(l => !l.ofertas.length).length };
}

/* ---------- Telas ---------- */

function vCotacoes() {
  const cot = UI.cot && S.rfq.find(x => x.id === UI.cot && x.tipo === 'cot');
  if (cot) return vCotacao(cot);
  const cots = COTS();
  return `${topo('Cotações', 'Cada planilha gerada na Pré-cotação ganha um número (BHC-0001, BHC-0002…). Quando o fornecedor devolver preenchida, suba aqui: o sistema acha a cotação pelo número e compara os preços.', '<button class="btn bo" data-a="cotSubir">⬆ Subir planilhas dos fornecedores</button>')}
  <div class="zona-planilhas" id="zonaPlanilhas" data-a="cotSubir"><b>Arraste aqui as planilhas devolvidas pelos fornecedores</b><span>pode ser várias de uma vez · ou clique pra escolher</span></div>
  <div class="card">
    ${cots.length ? `<div class="table-wrap"><table class="fichas"><thead><tr><th>Cotação</th><th>Gerada em</th><th>Marcas</th><th class="tr">Peças</th><th>Respostas</th><th class="tr">Melhor total</th><th></th></tr></thead><tbody>${cots.map(c => {
      const cmp = compararCotacao(c);
      return `<tr class="clicavel" data-a="cotAbrir" data-id="${esc(c.id)}"><td data-l="Cotação"><b>${rfqNum(c.num)}</b></td><td data-l="Gerada em">${fD(c.criado)}</td><td data-l="Marcas">${esc((c.marcas || []).join(', ') || '—')}</td><td data-l="Peças" class="tr">${c.itens.length}</td><td data-l="Respostas">${cmp.resps.length ? cmp.resps.map(r => `<span class="chip">${esc(fcurto(r.f))}</span>`).join(' ') : '<span class="td-sub">nenhuma ainda</span>'}</td><td data-l="Melhor total" class="tr">${cmp.total ? fU(cmp.total) : '—'}</td><td class="tc"><button class="icon-btn" data-a="cotDel" data-id="${esc(c.id)}" title="Excluir esta cotação" aria-label="Excluir a cotação ${rfqNum(c.num)}">✕</button></td></tr>`;
    }).join('')}</tbody></table></div>`
    : '<div class="vazio">Nenhuma cotação ainda. Gere a planilha na <a href="#precotacao">Pré-cotação</a>: ela já sai com o número da cotação.</div>'}
  </div>`;
}

function vCotacao(cot) {
  const cmp = compararCotacao(cot), { resps, linhas } = cmp;
  const cabForn = resps.map(r => `<th class="tc">${esc(fcurto(r.f))}</th>`).join('');
  const celula = (l, r) => {
    const o = l.ofertas.find(x => x.f === r.f);
    const ref = `${esc(cot.id)}|${esc(l.it.id)}|${esc(r.f)}`;
    if (!o) return `<td data-l="${esc(fcurto(r.f))}" class="tc preco-vazio">— <button type="button" class="link-btn em-linha" data-a="cotPreco" data-id="${ref}" title="Pôr um preço que ${esc(fcurto(r.f))} passou depois">+ preço</button></td>`;
    const barato = l.baratos.includes(r.f), ganha = l.ganhador === r.f;
    return `<td data-l="${esc(fcurto(r.f))}" class="tc preco${barato ? ' barato' : ''}${ganha ? ' ganha' : ''}" data-a="cotEscolher" data-id="${ref}" title="${ganha ? 'Ganhador desta peça' : 'Clique pra escolher este fornecedor pra esta peça'}">
      ${o.neg ? (o.p0 ? `<s class="riscado">${fPreco(o.p0)}</s> ` : '') : ''}<b>${fPreco(o.p)}</b><button type="button" class="btn-preco" data-a="cotPreco" data-id="${ref}" title="Mudar o preço (negociação)" aria-label="Mudar o preço de ${esc(fcurto(r.f))}">✎</button>${o.neg ? ' <span class="selo neg">negociado</span>' : ''}${barato ? ' <span class="selo">mais barato</span>' : ''}<small>${[o.cf && 'cód. ' + esc(o.cf), o.pz && esc(o.pz) + ' dias', o.obs && esc(o.obs)].filter(Boolean).join(' · ')}</small></td>`;
  };
  const resumo = Object.entries(cmp.porForn).sort((a, b) => b[1].n - a[1].n || b[1].total - a[1].total);
  const cardExtras = cmp.extras.length ? `<div class="card card-extras">
    <div class="btn-row-h" style="justify-content:space-between;margin-bottom:10px"><h3 class="card-title" style="margin:0">Itens a mais · não estavam na cotação (${cmp.extras.length})</h3><span class="dica">O fornecedor cotou além da lista (pedido urgente, por telefone…). Não entram na comparação nem no total.</span></div>
    <div class="table-wrap"><table class="fichas comparar extras"><thead><tr><th>Fornecedor</th><th>Foto</th><th>Descrição</th><th>Código deles</th><th class="tr">Qtd</th><th class="tr">Preço</th><th>Prazo</th><th>Obs.</th><th class="tr">Total</th></tr></thead><tbody>
    ${cmp.extras.map(e => { const src = e.foto ? FOTOS[idFotoExtra(e)] : ''; return `<tr>
      <td data-l="Fornecedor"><b class="ganhador">${esc(fcurto(e.f))}</b></td>
      <td data-l="Foto">${src ? `<img class="foto" src="${src}" alt="Foto" loading="lazy">` : '<span class="foto-vazia sem">—</span>'}</td>
      <td data-l="Descrição">${e.fora ? `<b>${esc(e.cod)}</b>${e.oem ? ' · ' + esc(e.oem) : ''} <span class="selo fora">não está nesta cotação</span>` : esc(e.desc || '—')}</td>
      <td data-l="Código deles">${esc(e.cf || '—')}</td>
      <td data-l="Qtd" class="tr">${N(e.q) ? fQ(N(e.q)) : '—'}</td>
      <td data-l="Preço" class="tr">${N(e.p) ? `<b>${fPreco(e.p)}</b>` : '—'}</td>
      <td data-l="Prazo">${e.pz ? esc(e.pz) + ' dias' : '—'}</td>
      <td data-l="Obs.">${esc(e.obs || '')}</td>
      <td data-l="Total" class="tr">${e.total ? fU(e.total) : '—'}</td></tr>`; }).join('')}
    </tbody></table></div>
  </div>` : '';
  const nItens = cot.itens.length;
  // pedidos de compra já gerados desta cotação; "falta" = fornecedor ganhador (ou com itens a mais) ainda sem pedido
  const peds = pedidosDaCotacao(cot);
  const falta = [...new Set([...linhas.filter(l => l.ganhador).map(l => l.ganhador), ...cmp.extras.map(e => e.f)])].some(f => !peds[f]);
  const cardPedidos = Object.keys(peds).length ? `<div class="card card-pedidos">
    <h3 class="card-title">Pedidos de compra gerados</h3>
    <div class="respostas">${Object.values(peds).map(p => { const tot = (p.itens || []).reduce((s, i) => s + N(i.q) * N(i.preco), 0), nu = (p.itens || []).filter(i => N(i.urg) > 0).length; return `<div class="resposta"><b>${esc(p.num)} · ${esc(fcurto(p.fornecedorId))}</b><span>${plural((p.itens || []).length, 'item', 'itens')} · ${fU(tot)}${nu ? ` · <span class="txt-urg">${plural(nu, 'urgente', 'urgentes')}</span>` : ''}</span><small>gerado em ${fD(p.data)}</small><div class="btn-row-h" style="margin-top:6px"><button class="btn blinha btn-pequeno" data-a="pcVer" data-id="${esc(p.id)}" title="Abre o PDF numa aba nova, só pra ver">Abrir pedido</button><button class="btn blinha btn-pequeno" data-a="pcPdf" data-id="${esc(p.id)}">⬇ PDF</button></div></div>`; }).join('')}</div>
  </div>` : '';
  const cardResumo = resps.length ? `<div class="card">
    <h3 class="card-title">Resumo da cotação</h3>
    <div class="tiles">${resumo.map(([fid, g]) => `<div class="tile"><span class="tile-rotulo">${esc(fcurto(fid))}</span><span class="tile-valor">${g.n} de ${nItens} ${nItens === 1 ? 'peça' : 'peças'}</span><span class="tile-sub">${g.n ? 'ganhando · ' + fU(g.total) : 'não ganha nenhuma peça'}${g.nx ? ` · <span class="txt-extra">+ ${plural(g.nx, 'item a mais', 'itens a mais')}</span>` : ''}</span></div>`).join('')}
      <div class="tile bom"><span class="tile-rotulo">Total da cotação</span><span class="tile-valor">${fU(cmp.total)}</span><span class="tile-sub">${cmp.semPreco ? plural(cmp.semPreco, 'peça ficou sem preço', 'peças ficaram sem preço') : 'todas as peças com preço'}${cmp.economia > 0 ? ' · negociação economizou ' + fU(cmp.economia) : ''}${cmp.extras.length ? ` · <span class="txt-extra">itens a mais: ${fU(cmp.totalExtras)} (fora do total)</span>` : ''}</span></div></div>
  </div>` : '';
  return `${topo('Cotação ' + rfqNum(cot.num), `Gerada em ${fD(cot.criado)} · ${plural(cot.itens.length, 'peça', 'peças')}${(cot.marcas || []).length ? ' · ' + esc(cot.marcas.join(', ')) : ''}`,
    `<button class="btn blinha" data-a="cotVoltar">← Todas as cotações</button><button class="btn ${resps.length ? 'blinha' : 'bo'}" data-a="cotSubir">⬆ Subir planilhas</button>${resps.length && falta ? `<button class="btn bo" data-a="pcGerar" data-id="${esc(cot.id)}">🧾 Gerar pedidos de compra</button>` : ''}`)}
  ${cardPedidos}
  ${cardResumo}
  <div class="card">
    <h3 class="card-title">Respostas dos fornecedores (${resps.length})</h3>
    ${resps.length ? `<div class="respostas">${resps.map(r => `<div class="resposta"><b>${esc(fcurto(r.f))}</b><span>${esc(r.empresa || F(r.f) && F(r.f).nome || '')}${r.vendedor ? ' · ' + esc(r.vendedor) : ''}</span><small>${esc(r.arquivo || '')} · recebida ${fD(r.recebido)} · ${plural(Object.values(r.itens || {}).filter(i => N(i.p) > 0).length, 'preço', 'preços')}${(r.extras || []).length ? ` · <span class="txt-extra">+ ${plural(r.extras.length, 'item a mais', 'itens a mais')}</span>` : ''}${r.numPlanilha ? ` · planilha dizia ${rfqNum(r.numPlanilha)}` : ''}</small><button class="icon-btn" data-a="cotDelResp" data-id="${esc(r.id)}" title="Tirar esta resposta" aria-label="Tirar esta resposta">✕</button></div>`).join('')}</div>`
      : '<div class="vazio">Nenhuma resposta ainda. Suba aqui as planilhas que os fornecedores devolverem preenchidas.</div>'}
  </div>
  ${resps.length ? `<div class="card">
    <div class="btn-row-h" style="justify-content:space-between;margin-bottom:10px"><h3 class="card-title" style="margin:0">Comparação de preços</h3><span class="dica">Verde = mais barato. Clique num preço pra escolher outro fornecedor naquela peça · ✎ muda o preço depois de negociar.</span></div>
    ${cmp.semPreco ? `<div class="aviso-sem-cot faixa">⚠ Há ${plural(cmp.semPreco, 'item que nenhum fornecedor cotou', 'itens que nenhum fornecedor cotou')}. Verifique! Estão em vermelho: procure outros fornecedores pra ${cmp.semPreco === 1 ? 'ele' : 'eles'}.</div>` : ''}
    <div class="table-wrap"><table class="fichas comparar"><thead><tr><th>Foto</th><th>Nosso código</th><th>Marca</th><th>Descrição</th><th>Obs.</th><th class="tr">Qtd</th>${cabForn}<th>Ganhador</th><th class="tr">Total</th></tr></thead><tbody>
    ${linhas.map(l => { const src = fotoDaFalta(l.it); return `<tr${l.ofertas.length ? '' : ' class="sem-cot"'}>
      <td data-l="Foto">${src ? `<img class="foto" src="${src}" alt="Foto" loading="lazy">` : '<span class="foto-vazia sem">—</span>'}</td>
      <td data-l="Nosso código"><b>${esc(l.it.cod || '—')}</b></td>
      <td data-l="Marca">${esc(l.it.marca || '')}</td>
      <td data-l="Descrição">${esc(l.it.desc || '')}</td>
      <td data-l="Obs.">${l.it.obs ? `<span class="obs-forn">${esc(l.it.obs)}</span>` : ''}</td>
      <td data-l="Qtd" class="tr">${N(l.it.q) ? fQ(N(l.it.q)) : '—'}</td>
      ${resps.map(r => celula(l, r)).join('')}
      <td data-l="Ganhador">${l.ganhador ? `<b class="ganhador">${esc(fcurto(l.ganhador))}</b>${l.manual ? `<small class="td-sub">escolhido à mão · <button type="button" class="link-btn em-linha" data-a="cotAuto" data-id="${esc(cot.id)}|${esc(l.it.id)}">voltar pro mais barato</button></small>` : (l.baratos.length > 1 ? '<small class="td-sub">empate no preço</small>' : '')}` : '<b class="ninguem">Ninguém cotou</b><small class="td-sub">procurar outro fornecedor</small>'}</td>
      <td data-l="Total" class="tr">${l.total ? fU(l.total) : '—'}</td></tr>`; }).join('')}
    </tbody></table></div>
  </div>
  ${cardExtras}` : ''}
  <div class="btn-row-h" style="justify-content:flex-end"><button class="btn bperigo" data-a="cotDel" data-id="${esc(cot.id)}">Excluir esta cotação</button></div>`;
}

TELAS.cotacoes = vCotacoes;

/* ---------- Ações ---------- */

function pedirPlanilhas() {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.multiple = true;
  inp.accept = '.xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel';
  inp.onchange = () => { if (inp.files.length) subirRespostas(inp.files); };
  inp.click();
}

// Preço negociado: fica em pn, junto do preço que veio na planilha (p), que não se perde.
function respDe(v) {
  const [cid, iid, fid] = v.split('|');
  return { cid, iid, fid, r: RESPS(cid).find(x => x.f === fid) };
}
function gravarPreco(v, pn) {
  const { iid, r } = respDe(v); if (!r) return;
  const o = { ...((r.itens || {})[iid] || {}) };
  if (pn > 0 && pn !== N(o.p)) o.pn = pn; else delete o.pn;
  const itens = { ...(r.itens || {}) };
  if (!N(o.p) && !o.pn) delete itens[iid]; else itens[iid] = o;
  salvar('rfq', { ...r, itens });
}
function janelaPreco(v) {
  const { cid, iid, r } = respDe(v), c = S.rfq.find(x => x.id === cid); if (!r || !c) return;
  const it = (c.itens || []).find(x => x.id === iid) || {}, o = (r.itens || {})[iid] || {};
  const p0 = N(o.p), atual = N(o.pn) || p0;
  modal({
    titulo: 'Preço · ' + fcurto(r.f), botao: 'Salvar preço',
    html: `<p class="inteiro" style="font-size:.86rem;line-height:1.5;margin:0"><b>${esc(it.cod || '—')}</b>${it.desc ? ' · ' + esc(it.desc) : ''}${N(it.q) ? ' · qtd ' + fQ(N(it.q)) : ''}<br>
        ${p0 ? `Preço da planilha: <b>${fPreco(p0)}</b>` : 'Este fornecedor não mandou preço pra esta peça na planilha.'}</p>
      <label class="field inteiro"><span class="rotulo">Preço negociado (US$ por unidade) <span class="rot-dica">· ${p0 ? 'em branco volta pro preço da planilha' : 'em branco tira o preço'}</span></span><input name="pn" id="f_pn" inputmode="decimal" value="${atual ? atual.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4, useGrouping: false }) : ''}" placeholder="ex.: 2,35"></label>`,
    extra: N(o.pn) && p0 ? `<button type="button" class="btn blinha" data-a="cotPrecoOriginal" data-id="${esc(v)}">Voltar pro preço da planilha</button>` : '',
    salvar: async fd => {
      const pn = N(fd.pn);
      if (String(fd.pn || '').trim() && !(pn > 0)) { toast('Escreva o preço em números, ex.: 2,35'); return false; }
      gravarPreco(v, pn); render();
      toast(pn && pn !== p0 ? 'Preço negociado salvo: ' + fPreco(pn) : p0 ? 'Voltou pro preço da planilha' : 'Preço tirado');
    }
  });
}

const A_COT = {
  cotSubir: () => pedirPlanilhas(),
  cotAbrir: id => { UI.cot = id; render(); window.scrollTo(0, 0); },
  cotVoltar: () => { UI.cot = null; render(); },
  cotEscolher: v => {
    const [cid, iid, fid] = v.split('|'), c = S.rfq.find(x => x.id === cid); if (!c) return;
    const l = compararCotacao(c).linhas.find(x => x.it.id === iid); if (!l) return;
    const escolha = { ...(c.escolha || {}) };
    if (l.baratos.length === 1 && l.baratos[0] === fid) delete escolha[iid]; else escolha[iid] = fid;
    salvar('rfq', { ...c, escolha }); render();
  },
  cotAuto: v => { const [cid, iid] = v.split('|'), c = S.rfq.find(x => x.id === cid); if (!c) return; const escolha = { ...(c.escolha || {}) }; delete escolha[iid]; salvar('rfq', { ...c, escolha }); render(); },
  cotPreco: v => janelaPreco(v),
  cotPrecoOriginal: v => { gravarPreco(v, null); fecharModal(); render(); },
  cotDelResp: id => { const r = S.rfq.find(x => x.id === id); if (!r) return; confirmar('Tirar esta resposta?', `Os preços de <b>${esc(fcurto(r.f))}</b> saem desta cotação. Dá pra subir a planilha de novo depois.`, 'Tirar', async () => { apagarFotosResp(r); excluir('rfq', id); render(); }); },
  cotDel: id => {
    const c = S.rfq.find(x => x.id === id && x.tipo === 'cot'); if (!c) return;
    const num = rfqNum(c.num), ids = new Set((c.itens || []).map(it => it.id));
    const naLista = FALTAS().filter(x => ids.has(x.id));
    const apagarCotacao = () => { firmarNumero(c.num); RESPS(id).forEach(r => { apagarFotosResp(r); excluir('rfq', r.id); }); excluir('rfq', id); UI.cot = null; render(); };
    if (!naLista.length) { confirmar('Excluir a cotação ' + num + '?', 'A cotação e as respostas dos fornecedores serão apagadas. As peças dela já não estão na pré-cotação.', 'Excluir', async () => apagarCotacao()); return; }
    const pc = plural(naLista.length, 'peça', 'peças');
    modal({
      titulo: 'Excluir a cotação ' + num + '?', botao: 'Continuar', semFoco: true,
      html: `<p class="inteiro" style="font-size:.88rem;line-height:1.5">A cotação e as respostas dos fornecedores serão apagadas. Esta cotação tem <b>${pc}</b> na pré-cotação.</p>
        <div class="field inteiro"><span class="rotulo">Deseja excluir as peças também da pré-cotação?</span>
        <div class="opcoes-forn">
          <label class="check"><input type="radio" name="pecas" value="manter" checked> <span><b>Não</b>, manter na pré-cotação</span> <span class="filtro-n">voltam pra “A cotar” e saem da ${num}</span></label>
          <label class="check"><input type="radio" name="pecas" value="apagar"> <span><b>Sim</b>, excluir as peças da pré-cotação também</span></label>
        </div></div>`,
      salvar: async fd => {
        if (fd.pecas !== 'apagar') { desvincularCotacao(c); apagarCotacao(); toast(num + ' excluída · ' + pc + ' de volta pra A cotar'); return; }
        confirmar('Excluir também as peças?', `Você excluirá as peças de futuras cotações.<br><br>${pc} da ${num} ${naLista.length === 1 ? 'sai' : 'saem'} da pré-cotação. As informações salvas de cada código continuam guardadas pra preencher sozinho se você anotar de novo.`, 'OK', async () => {
          naLista.forEach(x => excluirFalta(x.id)); apagarCotacao(); toast(num + ' excluída junto com ' + pc);
        });
        return false;   // a segunda janela já está aberta no lugar desta
      }
    });
  }
};

// Arrastar planilhas pra área da tela de Cotações.
document.addEventListener('dragover', e => { const z = e.target.closest && e.target.closest('#zonaPlanilhas'); if (z) { e.preventDefault(); z.classList.add('sobre'); } });
document.addEventListener('dragleave', e => { const z = e.target.closest && e.target.closest('#zonaPlanilhas'); if (z) z.classList.remove('sobre'); });
document.addEventListener('drop', e => {
  const z = e.target.closest && e.target.closest('#zonaPlanilhas'); if (!z) return;
  e.preventDefault(); z.classList.remove('sobre');
  if (e.dataTransfer && e.dataTransfer.files.length) subirRespostas(e.dataTransfer.files);
});
