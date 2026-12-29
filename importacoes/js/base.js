/* ============================================================================
   CONTROLE DE IMPORTAÇÃO — base.js
   Utilidades, dados, conversa com o servidor (Importacao.gs no Apps Script)
   e os cálculos (financeiro, custo por peça com os impostos de 2026/2027,
   alertas).

   Os dados ficam no servidor da BH (aba Importacao_Dados da planilha) e só
   aparecem pra quem entrou no sistema com as Importações liberadas. O que é
   gravado aqui vai primeiro pra uma fila no aparelho e sobe em seguida: sem
   internet, a fila espera e sobe sozinha quando a conexão volta.
   ============================================================================ */

const SYNC_URL = 'https://script.google.com/macros/s/AKfycbwDQZ4dAfEJ9eZs0CV4ceRvj6Pe_QNTaVuuZwT6285JWhcmlL-mpYR_YK7A6ikVkS27/exec';
const LS_CACHE = 'importacao_cache';
const LS_PENDENTES = 'importacao_pendentes';

/* ---------- Utilidades ---------- */

const $ = s => document.querySelector(s);
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Número digitado do jeito brasileiro ou americano: "1.234,56", "1234.56", "5,45", "US$ 12".
function N(v) {
  if (typeof v === 'number') return isFinite(v) ? v : 0;
  let s = String(v == null ? '' : v).replace(/[^\d.,-]/g, '');
  if (!s) return 0;
  const c = s.lastIndexOf(','), d = s.lastIndexOf('.');
  if (c > -1 && d > -1) s = c > d ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (c > -1) s = (s.match(/,/g).length > 1) ? s.replace(/,/g, '') : s.replace(',', '.');
  else if (d > -1 && s.match(/\./g).length > 1) s = s.replace(/\./g, '');
  const n = parseFloat(s);
  return isFinite(n) ? n : 0;
}
const nf2 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nf4 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const nfQ = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const fU = v => 'US$ ' + nf2.format(v || 0);
const fR = v => brl.format(v || 0);
const fX = v => v ? nf4.format(v) : '—';
const fQ = v => nfQ.format(v || 0);
const pad = n => String(n).padStart(2, '0');
const hoje = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const pd = s => { if (!s || !/^\d{4}-\d\d-\d\d$/.test(s)) return null; const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const fD = s => { const d = pd(s); return d ? pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear() : '—'; };
const dias = s => { const d = pd(s); return d ? Math.round((d - pd(hoje())) / 864e5) : null; };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const soma = (a, f) => a.reduce((s, x) => s + f(x), 0);
const plural = (n, um, varios) => n + ' ' + (n === 1 ? um : varios);
const normO = v => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

function lsGet(k, padrao) { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? padrao : v; } catch (e) { return padrao; } }
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }

function toast(t) { const e = $('#toast'); e.textContent = t; e.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { e.hidden = true; }, 3600); }
function sync(t, tipo) { const e = $('#syncIndicador'); e.textContent = t; e.className = 'sync-indicador' + (tipo ? ' ' + tipo : ''); }
function avisoTopo(html, ruim) { const e = $('#avisoTopo'); if (!html) { e.style.display = 'none'; return; } e.innerHTML = html; e.className = 'aviso-topo' + (ruim ? ' ruim' : ''); e.style.display = 'block'; }

/* ---------- Constantes do negócio ---------- */

// Etapas do pedido. As 4 primeiras (e "Recebido" em pedido antigo) a pessoa escolhe; Embarcado parcialmente,
// Embarcado, Recebido parcialmente e Recebido saem dos envios (js/envios.js), quando o pedido tem peças embarcadas.
const ETAPAS = [['rasc', 'Rascunho'], ['env', 'Solicitado'], ['prod', 'Em produção'], ['emb', 'Pronto p/ embarque'], ['embp', 'Embarcado parcialmente'], ['embt', 'Embarcado'], ['recp', 'Recebido parcialmente'], ['entr', 'Recebido']];
const etI = k => Math.max(0, ETAPAS.findIndex(s => s[0] === k));
const etL = k => ETAPAS[etI(k)][1];
const etK = k => ETAPAS[etI(k)][0];
const DOCS = [['pi', 'Proforma (PI) assinada'], ['inv', 'Invoice comercial'], ['pl', 'Packing list'], ['bl', 'BL / AWB'], ['co', 'Certificado de origem (se houver acordo)'], ['li', 'LI / anuências (se exigidas)'], ['duimp', 'DUIMP / DI registrada'], ['fed', 'Comprovante dos tributos federais'], ['icms', 'Comprovante ICMS (GARE/GNRE ou exoneração)'], ['ext', 'Extrato da DUIMP/DI e comprovante de importação'], ['nf', 'NF de entrada emitida']];
const GAR_STATUS = ['Aberta', 'Enviada ao fornecedor', 'Crédito aprovado', 'Peça reposta', 'Encerrada'];
const INCOTERMS = ['FOB', 'EXW', 'FCA', 'CFR', 'CIF', 'DAP', 'DDP'];
const AJ_PADRAO = { cambio: 5.40, pis: 2.1, cofins: 9.65, cbs: 11.2, ibs: 0.1, icms: 18, siscomex: 154.23, afrmm: 8, creditos: 'nao' };
const COLS = ['fornecedores', 'produtos', 'cotacoes', 'pedidos', 'garantias', 'rfq'];

/* ---------- Estado ---------- */

const S = { fornecedores: [], produtos: [], cotacoes: [], pedidos: [], garantias: [], rfq: [], aj: { ...AJ_PADRAO } };
let FOTOS = {};                    // produtoId -> foto pequena (data:image/jpeg...)
let versaoLocal = '';
let servidorPronto = false;
let carregado = false;             // já tem dados (do servidor ou da cópia do aparelho)
let fotosProntas = false;          // já buscou as fotos no servidor
let aoFecharModal = null;          // chamado uma vez quando a janela (modal) fecha
let semAcesso = false;
let falhaInicial = '';             // servidor não respondeu na abertura (e não há cópia no aparelho)

const F = id => S.fornecedores.find(x => x.id === id);
const P = id => S.produtos.find(x => x.id === id);
const PED = id => S.pedidos.find(x => x.id === id);
const fnome = id => { const f = F(id); return f ? (f.apelido ? f.apelido + ' · ' + f.nome : f.nome) : '—'; };
const fcurto = id => { const f = F(id); return f ? (f.apelido || f.nome) : '—'; };
const pnome = id => { const p = P(id); return p ? (p.sku ? p.sku + ' · ' : '') + p.nome : 'Produto removido'; };

function sessaoAtual() { return (lsGet('auth_session', null) || {}).sessao || ''; }
function quemSou() { return (lsGet('auth_session', null) || {}).nome || ''; }

/* ---------- Servidor ---------- */

async function api(action, dados, ms) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms || 60000);
  try {
    const r = await fetch(SYNC_URL, { method: 'POST', body: JSON.stringify(Object.assign({ action, sessao: sessaoAtual() }, dados || {})), signal: ctrl.signal });
    const j = await r.json();
    if (j && j.semLogin) { mostrarSemAcesso(j.erro); throw new Error(j.erro); }
    if (!j || j.ok !== true) throw new Error((j && j.erro) || 'O servidor não respondeu direito.');
    return j;
  } finally { clearTimeout(t); }
}

// Sem login (ou sem as Importações liberadas): some com os dados da tela e com a cópia do
// aparelho (o que ainda não subiu continua na fila, pra subir quando entrar de novo).
function mostrarSemAcesso(msg) {
  semAcesso = true;
  carregado = false;
  COLS.forEach(c => { S[c] = []; });
  FOTOS = {};
  try { localStorage.removeItem(LS_CACHE); } catch (e) {}
  avisoTopo('🔒 ' + esc(msg || 'Entre no sistema pelo menu principal.') + ' <a href="../index.html">Ir pro menu principal</a>', true);
  sync('🔒 Sem acesso', 'ruim');
  if (typeof render === 'function') render();
}

/* Fila de gravação: chave "coleção|id". Fica guardada no aparelho até o servidor confirmar. */
const PEND = Object.assign({ salvar: {}, excluir: {} }, lsGet(LS_PENDENTES, {}));
const temPendentes = () => Object.keys(PEND.salvar).length + Object.keys(PEND.excluir).length > 0;
let enviando = false, timerEnvio = null, timerRetentar = null;

function salvar(col, obj) {
  const o = JSON.parse(JSON.stringify(obj));
  if (!o.id) o.id = uid();
  o.upd = Date.now();
  o.por = quemSou();
  const a = S[col];
  const i = a.findIndex(x => x.id === o.id);
  if (i >= 0) a[i] = o; else a.push(o);
  const k = col + '|' + o.id;
  PEND.salvar[k] = { col, doc: o };
  delete PEND.excluir[k];
  agendarEnvio();
  return o;
}

function excluir(col, id) {
  S[col] = S[col].filter(x => x.id !== id);
  const k = col + '|' + id;
  delete PEND.salvar[k];
  PEND.excluir[k] = { col, id };
  agendarEnvio();
}

function agendarEnvio() {
  lsSet(LS_PENDENTES, PEND);
  guardarCopia();
  if (!servidorPronto) { if (!semAcesso) sync('Guardado no aparelho', ''); return; }
  sync('💾 Salvando…');
  clearTimeout(timerEnvio);
  timerEnvio = setTimeout(enviarPendentes, 500);
}

async function enviarPendentes() {
  if (enviando || !servidorPronto || semAcesso || !temPendentes()) return;
  enviando = true;
  clearTimeout(timerRetentar);
  try {
    // Até 300 registros por chamada (uma importação de planilha vira várias chamadas).
    while (temPendentes()) {
      const ks = Object.keys(PEND.salvar).slice(0, 300);
      const kx = Object.keys(PEND.excluir).slice(0, 300 - ks.length);
      const lote = { salvar: ks.map(k => PEND.salvar[k]), excluir: kx.map(k => PEND.excluir[k]) };
      const marcas = ks.map(k => PEND.salvar[k].doc.upd);
      const r = await api('importacaoSalvar', lote, 120000);
      // Só sai da fila o que não mudou de novo enquanto subia.
      ks.forEach((k, i) => { if (PEND.salvar[k] && PEND.salvar[k].doc.upd === marcas[i]) delete PEND.salvar[k]; });
      kx.forEach(k => { delete PEND.excluir[k]; });
      lsSet(LS_PENDENTES, PEND);
      const outroMexeu = versaoLocal && r.antes !== versaoLocal;
      versaoLocal = r.versao;
      if (outroMexeu) setTimeout(() => carregarTudo(true), 300);
    }
    sync('✓ Salvo', 'bom');
  } catch (err) {
    console.error(err);
    if (!semAcesso) {
      sync('⚠ Não salvou ainda — tentando de novo', 'ruim');
      timerRetentar = setTimeout(enviarPendentes, 15000);
    }
  } finally {
    enviando = false;
  }
}

// O que está na fila por cima do que veio do servidor (pra não sumir nada que ainda não subiu).
function aplicarPendentes() {
  Object.values(PEND.salvar).forEach(({ col, doc }) => {
    const a = S[col]; const i = a.findIndex(x => x.id === doc.id);
    if (i >= 0) a[i] = doc; else a.push(doc);
  });
  Object.values(PEND.excluir).forEach(({ col, id }) => { S[col] = S[col].filter(x => x.id !== id); });
}

function guardarCopia() {
  const copia = { versao: versaoLocal, aj: S.aj };
  COLS.forEach(c => { copia[c] = S[c]; });
  lsSet(LS_CACHE, copia);
}

function usarCopia() {
  const c = lsGet(LS_CACHE, null);
  if (!c) return false;
  COLS.forEach(k => { S[k] = Array.isArray(c[k]) ? c[k] : []; });
  S.aj = { ...AJ_PADRAO, ...(c.aj || {}) };
  versaoLocal = c.versao || '';
  aplicarPendentes();
  carregado = true;
  return true;
}

async function carregarTudo(silencioso) {
  if (!silencioso) sync('Carregando…');
  const r = await api('importacaoCarregar', null, 90000);
  COLS.forEach(c => { S[c] = Array.isArray(r.dados[c]) ? r.dados[c] : []; });
  S.aj = { ...AJ_PADRAO, ...(r.ajustes || {}) };
  versaoLocal = r.versao;
  aplicarPendentes();
  carregado = true;
  guardarCopia();
  if (r.danificados) toast(r.danificados + ' registro(s) danificado(s) na planilha foram ignorados.');
  if (!temPendentes()) sync('✓ Atualizado', 'bom');
  if (silencioso) renderFundo(); else render();
  catalogarPecas();
  if (typeof renumerarPedidosDeCotacao === 'function') renumerarPedidosDeCotacao();
  if (typeof migrarParaEnvios === 'function') migrarParaEnvios();
}

async function conferirMudancas() {
  if (!servidorPronto || semAcesso || enviando || temPendentes() || document.hidden) return;
  try {
    const r = await api('importacaoVersao', null, 20000);
    if (r.versao !== versaoLocal) await carregarTudo(true);
  } catch (e) { /* sem internet agora: tenta na próxima */ }
}

async function carregarFotos() {
  try { const r = await api('importacaoFotos', null, 90000); FOTOS = r.fotos || {}; fotosProntas = true; renderFundo(); catalogarPecas(); } catch (e) { console.error(e); }
}

// [{id, foto}] — várias por chamada.
async function salvarFotos(lista) {
  lista.forEach(x => { if (x.foto) FOTOS[x.id] = x.foto; else delete FOTOS[x.id]; });
  for (let i = 0; i < lista.length; i += 25) await api('importacaoSalvarFotos', { fotos: lista.slice(i, i + 25) }, 120000);
}

async function salvarAjustes(a) {
  const r = await api('importacaoAjustes', { ajustes: a });
  S.aj = { ...AJ_PADRAO, ...r.ajustes };
  versaoLocal = r.versao;
  guardarCopia();
}

/* ---------- Arquivos (Google Drive da empresa, pelo servidor) ---------- */

function lerBase64(file) {
  return new Promise((ok, falha) => {
    const fr = new FileReader();
    fr.onload = () => ok(String(fr.result).split(',')[1] || '');
    fr.onerror = () => falha(new Error('Não consegui ler o arquivo.'));
    fr.readAsDataURL(file);
  });
}

const TIPOS_ARQUIVO = /^(application\/pdf|image\/(png|jpeg|gif|webp))$/;
async function enviarArquivo(file) {
  if (!TIPOS_ARQUIVO.test(file.type)) throw new Error('Envie um PDF ou uma foto (JPG ou PNG).');
  if (file.size > 10 * 1024 * 1024) throw new Error('O arquivo passa de 10 MB.');
  const base64 = await lerBase64(file);
  const r = await api('importacaoEnviarArquivo', { nome: file.name, tipo: file.type, base64 }, 180000);
  return { id: r.id, nome: r.nome, tipo: r.tipo, kb: r.kb, data: hoje() };
}

const urlsArquivos = {};
async function urlDoArquivo(id) {
  if (urlsArquivos[id]) return urlsArquivos[id];
  const r = await api('importacaoArquivo', { id }, 120000);
  const bin = atob(r.base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return (urlsArquivos[id] = { url: URL.createObjectURL(new Blob([bytes], { type: r.tipo })), tipo: r.tipo, nome: r.nome });
}

/* ---------- Cálculos ---------- */

// Financeiro do pedido: total dos itens, quanto foi pago (US$ e R$), câmbio médio.
function fin(p) {
  const fob = soma(p.itens || [], i => N(i.q) * N(i.preco));
  const pg = (p.pagamentos || []).filter(x => x.pago === 'sim');
  const prev = (p.pagamentos || []).filter(x => x.pago !== 'sim');
  const pagoU = soma(pg, x => N(x.usd)), pagoR = soma(pg, x => N(x.usd) * N(x.cambio));
  const prox = prev.filter(x => x.data).sort((a, b) => a.data < b.data ? -1 : 1)[0];
  return { fob, pagoU, pagoR, resta: Math.max(0, fob - pagoU), cm: pagoU ? pagoR / pagoU : 0, prox, prev };
}

// Custo final por peça. A mercadoria entra pelo câmbio de cada pagamento (o que falta,
// pelo câmbio de referência); os impostos, pelo câmbio da DUIMP. Rateio pelo valor de
// cada item. Regra de 2027 (CBS/IBS no lugar de PIS/COFINS, IPI zerado) pela data da DUIMP.
function custo(p) {
  const A = S.aj, f = fin(p), it = (p.itens || []).filter(i => N(i.q) > 0 && N(i.preco) > 0);
  const cDI = N(p.cambioDI) || N(A.cambio), ref = p.dataDI || hoje(), r27 = ref >= '2027-01-01';
  const fr = N(p.frete), sg = N(p.seguro), VA = (f.fob + fr + sg) * cDI;
  const sis = p.siscomex !== undefined && p.siscomex !== '' ? N(p.siscomex) : N(A.siscomex);
  const afr = p.modal === 'Aéreo' ? 0 : fr * cDI * N(A.afrmm) / 100;
  const ic = (p.icms !== undefined && p.icms !== '' ? N(p.icms) : N(A.icms)) / 100;
  const prodR = f.pagoR + f.resta * N(A.cambio);
  const L = it.map(i => {
    const q = N(i.q), sh = f.fob ? q * N(i.preco) / f.fob : 0, va = VA * sh, ii = va * N(i.ii) / 100, ipi = r27 ? 0 : (va + ii) * N(i.ipi) / 100;
    const s = sis * sh, a = afr * sh, da = N(p.despAd) * sh, dl = N(p.despLoc) * sh, pf = N(p.porFora) * sh;
    let pis = 0, cof = 0, cbs = 0, ibs = 0;
    if (r27) { const b = va + ii + s + a + da; cbs = b * N(A.cbs) / 100; ibs = b * N(A.ibs) / 100; }
    else { pis = va * N(A.pis) / 100; cof = va * N(A.cofins) / 100; }
    const icm = ic < 1 ? (va + ii + ipi + pis + cof + s + a + da) / (1 - ic) * ic : 0;
    const prod = prodR * sh, frs = (fr + sg) * cDI * sh;
    const tot = prod + frs + ii + ipi + pis + cof + cbs + ibs + icm + s + a + da + dl + pf, cred = ipi + pis + cof + cbs + ibs + icm;
    return { i, q, va, ii, ipi, pis, cof, cbs, ibs, icm, s, a, da, dl, pf, prod, frs, tot, cred, un: tot / q, unL: (tot - cred) / q, fator: tot / q / N(i.preco) };
  });
  const T = k => soma(L, x => x[k]);
  return { L, r27, cDI, VA, T, ref, fob: f.fob };
}

const docsOk = p => DOCS.filter(d => p.docs && p.docs[d[0]]).length;

function atrasado(p) {
  return (p.pagamentos || []).some(x => x.pago !== 'sim' && x.data && dias(x.data) < 0) ||
    (['env', 'prod', 'emb', 'embp'].includes(p.status) && p.prazoEntrega && dias(p.prazoEntrega) < 0);
}

// Lista do "Atenção agora": vencimentos, atrasos, chegadas e documentos faltando.
function alertas() {
  const out = [];
  const d1 = (n, um, varios) => n + ' ' + (n === 1 ? um : varios);
  S.pedidos.forEach(p => {
    const n = p.num || 'Pedido', fo = fnome(p.fornecedorId), k = p.status || 'rasc', s = n + ' · ' + fo;
    (p.pagamentos || []).filter(x => x.pago !== 'sim' && x.data).forEach(x => {
      const d = dias(x.data);
      if (d < 0) out.push({ c: 'r', o: d, tipo: 'Pagamento vencido', t: `há ${d1(-d, 'dia', 'dias')}: ${fU(N(x.usd))}`, s, id: p.id, aba: 'pagamentos' });
      else if (d <= 10) out.push({ c: 'w', o: d, tipo: 'Pagamento', t: d === 0 ? `vence hoje: ${fU(N(x.usd))}` : `em ${d1(d, 'dia', 'dias')}: ${fU(N(x.usd))}`, s, id: p.id, aba: 'pagamentos' });
    });
    if (['env', 'prod', 'emb', 'embp'].includes(k) && p.prazoEntrega) {
      const d = dias(p.prazoEntrega);
      const sd = k === 'embp' && typeof saldoPedido === 'function' ? saldoPedido(p) : null;
      const falta = sd ? ` (faltam ${d1(sd.faltaItens, 'item', 'itens')} para enviar)` : '';
      if (d < 0) out.push({ c: 'r', o: d, tipo: 'Fornecedor atrasado', t: `${d1(-d, 'dia', 'dias')} além do prazo de entrega${falta}`, s, id: p.id, aba: sd ? 'envios' : 'itens' });
      else if (d <= 7) out.push({ c: 'w', o: d, tipo: 'Prazo do fornecedor', t: `termina em ${d1(d, 'dia', 'dias')}${falta}`, s, id: p.id, aba: sd ? 'envios' : 'itens' });
    }
    if (typeof enviosDoPedido === 'function' && enviosDoPedido(p).some(e => e.status === 'porto')) {
      const falta = DOCS.length - docsOk(p) - (p.docs && p.docs.nf ? 0 : 1);
      if (falta > 0) out.push({ c: 'w', o: 5, tipo: 'Documentos', t: `faltam ${d1(falta, 'documento', 'documentos')} para o desembaraço`, s, id: p.id, aba: 'documentos' });
    }
    if (k === 'entr' && !(p.docs && p.docs.nf)) out.push({ c: 'r', o: 0, tipo: 'Sem NF de entrada', t: 'mercadoria entregue sem a NF de entrada', s, id: p.id, aba: 'documentos' });
  });
  // Envios (containers): chegada prevista
  if (typeof ENVIOS === 'function') ENVIOS().filter(e => e.status === 'trans' && e.eta).forEach(e => {
    const d = dias(e.eta), s = envNum(e.num) + ' · ' + pedidosDoEnvio(e).map(p => p.num).join(', ');
    if (d < 0) out.push({ c: 'w', o: d, tipo: 'Chegada', t: `a data prevista do container passou há ${d1(-d, 'dia', 'dias')}: atualize o envio ou anexe a DUIMP`, s, env: e.id });
    else if (d <= 7) out.push({ c: 'b', o: d, tipo: 'Chegada', t: `o container chega em ${d1(d, 'dia', 'dias')} (${fD(e.eta)})`, s, env: e.id });
  });
  S.garantias.filter(g => g.status !== 'Encerrada' && g.data && dias(g.data) < -30).forEach(g => {
    const p = PED(g.pedidoId);
    out.push({ c: 'w', o: 20, tipo: 'Garantia parada', t: `aberta há ${-dias(g.data)} dias: ${pnome(g.produtoId)}`, s: p ? p.num + ' · ' + fnome(p.fornecedorId) : '', gar: g.id });
  });
  return out.sort((a, b) => ({ r: 0, w: 1, b: 2 }[a.c] - { r: 0, w: 1, b: 2 }[b.c]) || a.o - b.o);
}

// Última cotação de um produto (de um fornecedor, se informado).
function ultimaCotacao(pid, fid) {
  return S.cotacoes.filter(c => c.produtoId === pid && (!fid || c.fornecedorId === fid))
    .sort((a, b) => (b.data || '').localeCompare(a.data || ''))[0] || null;
}

function proximoNumero() {
  const y = new Date().getFullYear();
  const re = new RegExp('^IMP-' + y + '-(\\d+)$');
  const n = Math.max(0, ...S.pedidos.map(p => { const m = String(p.num || '').match(re); return m ? +m[1] : 0; }));
  return `IMP-${y}-${String(n + 1).padStart(3, '0')}`;
}
