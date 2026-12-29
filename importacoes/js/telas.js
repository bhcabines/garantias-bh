/* ============================================================================
   CONTROLE DE IMPORTAÇÃO — telas.js
   Monta o HTML de cada tela a partir do estado (S). Nada aqui grava dados:
   os botões têm data-a="ação" e quem responde é o acoes.js.
   ============================================================================ */

const UI = {
  v: 'painel',         // tela aberta
  ped: null,           // pedido aberto
  aba: 'itens',        // aba do pedido aberto
  f: 'ativos',         // filtro da lista de pedidos
  q: '',               // busca na lista de pedidos
  gp: {},              // grupos de cotação abertos na lista de pedidos (id da cotação → true)
  env: null,           // envio aberto (js/envios.js)
  ef: 'ativos',        // filtro da lista de envios
  iq: '',              // busca nos itens do pedido
  in: 200,             // itens do pedido visíveis
  pq: '',              // busca em produtos
  pf: '',              // filtro de fornecedor em produtos
  pn: 60,              // produtos visíveis
  ff: 'abertos',       // filtro da lista de faltantes
  fq: '',              // busca na lista de faltantes
  fm: '',              // aba de marca da pré-cotação ('' = todas) — também é a marca de quem for anotado
  fn: { cod: '', marca: '', desc: '', oem: '', obs: '', q: '' },   // peça faltante sendo anotada
  fnPid: ''            // produto já cadastrado com o mesmo código (traz a foto)
};
let fotoNova = '';     // foto da peça faltante sendo anotada (ainda sem linha)

/* ---------- Pedaços reaproveitados ---------- */

function chipEtapa(k) {
  const kk = etK(k);
  return `<span class="chip chip-etapa et-${kk}"><span class="ponto"></span>${esc(etL(kk))}</span>`;
}

function fotoHtml(p, editavel) {
  if (!p) return '';
  if (FOTOS[p.id]) return `<img class="foto" src="${FOTOS[p.id]}" alt="Foto de ${esc(p.nome)}" loading="lazy" data-a="zoomP" data-id="${esc(p.id)}">`;
  return editavel ? `<button type="button" class="foto-vazia" data-a="fotoProd" data-id="${esc(p.id)}" title="Pôr foto">+ foto</button>` : '<span class="foto-vazia" style="cursor:default">sem foto</span>';
}

function notaExemplos() {
  return COLS.some(c => S[c].some(x => x.ex))
    ? '<div class="aviso-caixa">Alguns registros são <b>exemplos</b> do programa antigo. Quando quiser, apague em ⚙️ Ajustes › Limpar exemplos.</div>'
    : '';
}

function topo(titulo, sub, acoes) {
  return `<div class="topo"><div><h2>${titulo}</h2>${sub ? `<p>${sub}</p>` : ''}</div>${acoes ? `<div class="btn-row-h">${acoes}</div>` : ''}</div>`;
}

function tile(rotulo, valor, sub, classe) {
  return `<div class="tile${classe ? ' ' + classe : ''}"><span class="tile-rotulo">${rotulo}</span><span class="tile-valor" title="${esc(String(valor).replace(/<[^>]+>/g, ''))}">${valor}</span>${sub ? `<span class="tile-sub">${sub}</span>` : ''}</div>`;
}

// Campos de formulário. f: {k, l (rótulo), t (tipo), o (opções), h (dica), r (obrigatório), inteiro, v (padrão)}
function campos(lista, d) {
  d = d || {};
  return lista.map(f => {
    const v = d[f.k] != null && d[f.k] !== '' ? d[f.k] : (f.v != null ? f.v : '');
    const id = 'f_' + f.k;
    let inp;
    if (f.t === 'select') inp = `<select id="${id}" name="${f.k}">${f.o.map(o => { const [val, lab] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(val)}" ${String(v) === String(val) ? 'selected' : ''}>${esc(lab)}</option>`; }).join('')}</select>`;
    else if (f.t === 'textarea') inp = `<textarea id="${id}" name="${f.k}">${esc(v)}</textarea>`;
    else if (f.t === 'number') inp = `<input id="${id}" name="${f.k}" type="text" inputmode="decimal" value="${esc(typeof v === 'number' ? String(v).replace('.', ',') : v)}" autocomplete="off">`;
    else inp = `<input id="${id}" name="${f.k}" type="${f.t || 'text'}" value="${esc(v)}" ${f.r ? 'required' : ''} autocomplete="off">`;
    return `<div class="field${f.inteiro ? ' inteiro' : ''}"><label for="${id}">${esc(f.l)}${f.r ? ' *' : ''}</label>${inp}${f.h ? `<span class="label-dica">${esc(f.h)}</span>` : ''}</div>`;
  }).join('');
}

/* ---------- Painel ---------- */

function cartaoKanban(p, filho) {
  const f = fin(p), late = atrasado(p);
  const sd = ['embp', 'recp'].includes(p.status) ? saldoPedido(p) : null, cheg = ['embp', 'embt', 'recp'].includes(p.status) ? proximaChegada(p) : '';
  const quando = cheg ? 'Chega ' + fD(cheg)
    : ['env', 'prod', 'emb', 'embp'].includes(p.status) && p.prazoEntrega ? 'Prazo ' + fD(p.prazoEntrega)
    : p.status === 'entr' ? 'Recebido ' + fD(p.datas && p.datas.entr) : '';
  return `<button class="kb-card${late ? ' atrasado' : ''}${filho ? ' kb-filho' : ''}" data-a="ped" data-id="${esc(p.id)}"><b>${esc(p.num).replace(/_/g, '_<wbr>')}</b>${p.cotNum && !filho && !/^Order_/.test(p.num || '') ? `<small>Cotação ${rfqNum(p.cotNum)}</small>` : ''}<small>${esc(fcurto(p.fornecedorId))}</small><small class="num">${fU(f.fob)}</small>${sd && sd.faltaItens ? `<small class="kb-falta">falta enviar ${plural(sd.faltaItens, 'item', 'itens')}</small>` : ''}${quando ? `<small>${esc(quando)}</small>` : ''}${late ? '<small class="kb-alerta">⚠ atrasado</small>' : ''}</button>`;
}

// No painel, os pedidos da mesma cotação viram um cartão só; clicar abre os pedidos dela
function cartaoGrupoKanban(g) {
  const aberto = !!UI.gp[g.cot], atras = g.ps.some(atrasado);
  return `<button class="kb-card kb-grupo${atras ? ' atrasado' : ''}${aberto ? ' aberto' : ''}" data-a="grupoPed" data-id="${esc(g.cot)}" aria-expanded="${aberto}"><b><span class="seta-grupo">${aberto ? '▾' : '▸'}</span>${g.num ? rfqNum(g.num) : 'Cotação'}</b><small>${plural(g.ps.length, 'pedido', 'pedidos')}</small><small>${esc(g.ps.map(p => fcurto(p.fornecedorId)).join(', '))}</small><small class="num">${fU(soma(g.ps, p => fin(p).fob))}</small>${atras ? '<small class="kb-alerta">⚠ atrasado</small>' : ''}</button>${aberto ? `<div class="kb-filhos">${g.ps.map(p => cartaoKanban(p, true)).join('')}</div>` : ''}`;
}
function cartoesKanban(ps) {
  return blocosPedidos(ps).map(b => !b.cot ? cartaoKanban(b.p) : b.ps.length === 1 ? cartaoKanban(b.ps[0]) : cartaoGrupoKanban(b)).join('');
}

function vPainel() {
  if (!S.pedidos.length && !S.fornecedores.length && !S.produtos.length) {
    return `${topo('Bem-vindo ao Controle de Importação', 'Pedidos, pagamentos com câmbio, custo final por peça, logística, documentos da NF e garantia, tudo num lugar só.')}
    <div class="card"><h3 class="card-title">Por onde começar</h3>
      <ol class="dica" style="padding-left:20px;display:flex;flex-direction:column;gap:8px;font-size:.86rem;color:var(--dark)">
        <li>Cadastre o <b>fornecedor</b> em 🏭 Fornecedores.</li>
        <li>Cadastre os <b>produtos</b> ou importe a planilha de preços do fornecedor em 🔩 Produtos e cotações.</li>
        <li>Crie o <b>pedido</b> em 📦 Pedidos (ou importe a planilha/proforma do pedido). Daí é só ir avançando as etapas, lançando os pagamentos e marcando os documentos.</li>
        <li>Já usava o programa antigo? Em ⚙️ Ajustes › <b>Trazer dados do programa antigo</b> você traz tudo de uma vez.</li>
      </ol>
      <div class="btn-row-h" style="margin-top:14px"><button class="btn bo" data-a="novoForn">+ Cadastrar fornecedor</button><a class="btn blinha" href="#ajustes">Trazer dados do programa antigo</a></div>
    </div>`;
  }
  const ativos = S.pedidos.filter(p => p.status !== 'entr' && etK(p.status) !== 'rasc');
  const aPagar = soma(S.pedidos.filter(p => etK(p.status) !== 'rasc'), p => fin(p).resta);
  const caminho = ENVIOS().filter(e => e.status !== 'receb').length;
  const prev = S.pedidos.flatMap(p => (p.pagamentos || []).filter(x => x.pago !== 'sim' && x.data).map(x => ({ ...x, p })));
  const v30 = soma(prev.filter(x => dias(x.data) <= 30), x => N(x.usd));
  const gA = S.garantias.filter(g => g.status !== 'Encerrada'), gC = soma(gA, g => N(g.valor));
  const al = alertas();
  const titulo = !S.pedidos.length ? 'Nenhum pedido ainda' : (aPagar || caminho) ? `${fU(aPagar)} a pagar e ${plural(caminho, 'carga a caminho', 'cargas a caminho')}` : 'Tudo pago e entregue';
  const larguras = [];   // etapa com pedido ganha coluna mais larga; vazia fica estreita
  const colunas = ETAPAS.map(([k, l]) => {
    const ps = S.pedidos.filter(p => etK(p.status) === k && (k !== 'entr' || !(p.datas && p.datas.entr) || dias(p.datas.entr) >= -45));
    larguras.push(ps.length ? 'minmax(150px,1.6fr)' : 'minmax(100px,1fr)');
    return `<div class="kb-col et-${k}${ps.length ? '' : ' kb-col-vazia'}"><div class="kb-head"><span>${l.replace(/\//g, "/<wbr>")}</span><span class="kb-n">${ps.length}</span></div><div class="kb-lane">${ps.length ? cartoesKanban(ps) : '<div class="kb-vazio">—</div>'}</div></div>`;
  }).join('');
  return `${notaExemplos()}
  ${topo(esc(titulo), `${plural(ativos.length, 'pedido em andamento', 'pedidos em andamento')} · câmbio de referência ${fX(N(S.aj.cambio))} (muda em Ajustes)`, '<button class="btn bo" data-a="novoPed">+ Novo pedido</button>')}
  <div class="tiles">
    ${tile('A pagar aos fornecedores', fU(aPagar), '≈ ' + fR(aPagar * N(S.aj.cambio)))}
    ${tile('Vence em 30 dias', fU(v30), prev.some(x => dias(x.data) < 0) ? '⚠ tem pagamento vencido' : 'sem vencidos', prev.some(x => dias(x.data) < 0) ? 'ruim' : '')}
    ${tile('Containers a caminho', caminho, 'em trânsito, no porto ou vindo pra empresa')}
    ${tile('Garantias abertas', gA.length, gC ? fU(gC) + ' a recuperar' : 'nada a recuperar', gA.length ? 'ruim' : '')}
  </div>
  <div class="card"><h3 class="card-title">Pedidos por etapa <span class="muted" style="text-transform:none;letter-spacing:0;font-weight:500">clique num pedido para abrir · pedidos da mesma cotação ficam juntos, clique para ver · entregues somem depois de 45 dias</span></h3>
    <div class="kanban-wrap"><div class="kanban${/kb-card/.test(colunas) ? '' : ' kanban-sem-pedidos'}" style="grid-template-columns:${larguras.join(' ')}">${colunas}</div></div>
  </div>
  ${quadroEnvios()}
  <div class="grid2">
    <div class="card"><h3 class="card-title">Atenção agora</h3>${al.length ? al.slice(0, 12).map(a => `<div class="alerta ${a.c}" data-a="${a.gar ? 'editGar' : a.env ? 'env' : 'ped'}" data-id="${esc(a.gar || a.env || a.id)}" ${a.aba ? `data-aba="${a.aba}"` : ''}><span class="ponto"></span><div><span class="alerta-tipo">${esc(a.tipo)}</span> ${esc(a.t)}<small>${esc(a.s)}</small></div></div>`).join('') : '<div class="vazio">Nada pendente. Vencimentos, atrasos, chegadas e documentos faltando aparecem aqui.</div>'}</div>
    <div class="card"><h3 class="card-title">Próximos pagamentos</h3>${prev.length ? `<div class="table-wrap"><table><tbody>${prev.sort((a, b) => a.data < b.data ? -1 : 1).slice(0, 8).map(x => `<tr class="clicavel" data-a="ped" data-id="${esc(x.p.id)}" data-aba="pagamentos"><td><span class="num">${fD(x.data)}</span><span class="td-sub">${esc(x.p.num)} · ${esc(fcurto(x.p.fornecedorId))}${x.desc ? ' · ' + esc(x.desc) : ''}</span></td><td class="tr"><b class="num">${fU(N(x.usd))}</b><span class="td-sub">${dias(x.data) < 0 ? '<span class="chip chip-vermelho">vencido</span>' : dias(x.data) === 0 ? 'hoje' : 'em ' + plural(dias(x.data), 'dia', 'dias')}</span></td></tr>`).join('')}</tbody></table></div>` : '<div class="vazio">Sem pagamentos previstos. Lance o sinal e o saldo de cada pedido na aba Pagamentos.</div>'}</div>
  </div>`;
}

/* ---------- Pré-cotação (lista de peças faltantes) ---------- */
// Cada peça faltante é um registro da coleção "rfq" com tipo "falta" (uma linha = um registro,
// assim duas pessoas anotando ao mesmo tempo não apagam o que a outra escreveu).

const SITU = [['cotar', 'A cotar'], ['cotando', 'Em cotação'], ['ok', 'Resolvido']];
const FALTAS = () => S.rfq.filter(x => x.tipo === 'falta');
const situ = x => x.situ || 'cotar';
// Marcas fixas (abas). Qualquer outra coisa (ou nada) conta como "Diversos".
const MARCAS = ['MB', 'Volvo', 'Scania', 'Daf', 'Iveco', 'Diversos'];
function normMarca(v) {
  const s = String(v || '').trim().toUpperCase();
  if (/^(MB|M\.B\.?|MERCEDES)/.test(s)) return 'MB';
  return MARCAS.find(m => m.toUpperCase() === s) || 'Diversos';
}
const marcaDe = x => normMarca(x.marca);
const daMarca = (x, fm) => !fm || marcaDe(x) === fm;
const LS_MARCA = 'importacao_marca';
UI.fm = MARCAS.includes(lsGet(LS_MARCA, '')) ? lsGet(LS_MARCA, '') : '';
const opcoesMarca = sel => MARCAS.map(m => `<option value="${m}" ${m === sel ? 'selected' : ''}>${m}</option>`).join('');

// Cadastro das peças já anotadas (um por código): guarda marca, descrição, original e foto,
// pra preencher sozinho quando o código for digitado de novo — mesmo depois que a linha sai da lista.
const PECAS = () => S.rfq.filter(x => x.tipo === 'peca');
function pecaId(cod) {
  const s = String(cod || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, c => '_' + c.charCodeAt(0).toString(16));
  if (s.length <= 74) return 'pc_' + s;
  let h = 5381; for (const c of s) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0;
  return 'pc_' + s.slice(0, 60) + '_' + h.toString(36);
}
const pecaDe = cod => String(cod || '').trim() ? S.rfq.find(x => x.id === pecaId(cod) && x.tipo === 'peca') || null : null;
const fotoDaFalta = x => FOTOS[x.id] || (String(x.cod || '').trim() && FOTOS[pecaId(x.cod)]) || (x.pid && FOTOS[x.pid]) || '';

function fotoFalta(x) {
  const src = fotoDaFalta(x);
  return src ? `<img class="foto" src="${src}" alt="Foto" loading="lazy" data-a="ftFoto" data-id="${esc(x.id)}">`
    : `<button type="button" class="foto-vazia" data-a="ftFoto" data-id="${esc(x.id)}" title="Pôr foto (ou cole com Ctrl+V)">+ foto</button>`;
}

function faltasFiltradas() {
  const toks = UI.fq.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return FALTAS()
    .filter(x => UI.ff === 'todos' || (UI.ff === 'abertos' ? situ(x) !== 'ok' : situ(x) === UI.ff))
    .filter(x => daMarca(x, UI.fm))
    .filter(x => { const t = [x.cod, marcaDe(x), x.desc, x.oem, x.obs].join(' ').toLowerCase() + ' ' + normO(x.oem).toLowerCase(); return toks.every(k => t.includes(k)); })
    .sort((a, b) => (a.ts || 0) - (b.ts || 0));
}

function linhaFalta(x) {
  const s = situ(x), id = esc(x.id);
  const env = (x.envios || []).map(e => `${esc(fcurto(e.f))} em ${fD(e.d).slice(0, 5)}`).join(', ');
  return `<tr data-falta="${id}">
    <td data-l="Foto">${fotoFalta(x)}</td>
    <td data-l="Código da peça"><input class="tbl-input cod" data-ft="cod" data-id="${id}" value="${esc(x.cod || '')}" aria-label="Código da peça"></td>
    <td data-l="Marca"><select class="tbl-input marca" data-ft="marca" data-id="${id}" aria-label="Marca">${opcoesMarca(marcaDe(x))}</select></td>
    <td data-l="Descrição" class="col-desc"><input class="tbl-input txt" data-ft="desc" data-id="${id}" value="${esc(x.desc || '')}" aria-label="Descrição"></td>
    <td data-l="Código original"><input class="tbl-input cod" data-ft="oem" data-id="${id}" value="${esc(x.oem || '')}" aria-label="Código original"></td>
    <td data-l="Obs. p/ fornecedor" class="col-obs"><input class="tbl-input txt" data-ft="obs" data-id="${id}" value="${esc(x.obs || '')}" placeholder="—" aria-label="Observação para o fornecedor"></td>
    <td data-l="Qtd" class="tr"><input class="tbl-input curto" data-ft="q" data-id="${id}" value="${x.q === '' || x.q == null ? '' : esc(fQ(N(x.q)))}" inputmode="decimal" aria-label="Quantidade a cotar"></td>
    <td data-l="Situação"><select class="sel-situ s-${s}" data-ft="situ" data-id="${id}" aria-label="Situação">${SITU.map(([k, l]) => `<option value="${k}" ${k === s ? 'selected' : ''}>${l}</option>`).join('')}</select>${env || x.rfq ? `<span class="td-sub">${x.rfq ? `<a href="#cotacoes" class="link-rfq">${rfqNum(x.rfq)}</a>${env ? ' · ' : ''}` : ''}${env ? 'enviada a ' + env : ''}</span>` : ''}</td>
    <td><button class="icon-btn" data-a="ftDel" data-id="${id}" title="Apagar da lista" aria-label="Apagar da lista">✕</button></td>
  </tr>`;
}

function vFaltantes() {
  const todas = FALTAS(), lista = faltasFiltradas();
  const daAba = todas.filter(x => daMarca(x, UI.fm));
  const n = k => daAba.filter(x => situ(x) === k).length;
  const filtros = [['abertos', 'Em aberto', n('cotar') + n('cotando')], ['cotar', 'A cotar', n('cotar')], ['cotando', 'Em cotação', n('cotando')], ['ok', 'Resolvidos', n('ok')], ['todos', 'Todas', daAba.length]];
  const fn = UI.fn, fotoN = fotoNova || (pecaDe(fn.cod) && FOTOS[pecaId(fn.cod)]) || (UI.fnPid && FOTOS[UI.fnPid]);
  const marcaNova = normMarca(fn.marca || UI.fm || 'Diversos');
  const abertasDa = m => todas.filter(x => situ(x) !== 'ok' && daMarca(x, m)).length;
  return `${topo('Pré-cotação', 'Peças que faltam e vão ser cotadas. Escolha a marca na aba, anote as peças (com foto) e gere a planilha de cotação pra mandar ao fornecedor.', `${todas.some(x => situ(x) === 'ok') ? '<button class="btn blinha" data-a="ftLimpaOk">Limpar resolvidos</button>' : ''}<button class="btn bo" data-a="ftPlanilha">⬇ Planilha de cotação</button>`)}
  <div class="abas abas-marcas" role="tablist" aria-label="Marca">${[['', 'Todas'], ...MARCAS.map(m => [m, m])].map(([k, l]) => { const c = abertasDa(k); return `<button class="aba" role="tab" aria-selected="${UI.fm === k}" data-a="abaMarca" data-id="${k}">${l}${c ? ` <span class="chip">${c}</span>` : ''}</button>`; }).join('')}</div>
  <form class="card" id="formFalta" autocomplete="off" novalidate>
    <h3 class="card-title">Anotar peça${UI.fm ? ' · ' + esc(UI.fm) : ''}</h3>
    <div class="falta-campos">
      <div class="field falta-foto"><span class="rotulo">Foto</span>${fotoN ? `<img class="foto" src="${fotoN}" alt="Foto da peça" data-a="ftFotoNova" title="Trocar a foto">` : '<button type="button" class="foto-vazia" data-a="ftFotoNova" title="Escolher foto (ou cole com Ctrl+V)">+ foto</button>'}</div>
      <div class="field falta-cod"><label for="ftCod">Código da peça</label><input id="ftCod" name="cod" list="listaPecas" value="${esc(fn.cod)}"><datalist id="listaPecas">${PECAS().map(p => `<option value="${esc(p.cod)}">${esc(p.desc || '')} · ${esc(normMarca(p.marca))}</option>`).join('')}</datalist></div>
      <div class="field falta-marca"><label for="ftMarca">Marca</label><select id="ftMarca" name="marca">${opcoesMarca(marcaNova)}</select></div>
      <div class="field falta-desc"><label for="ftDesc">Descrição *</label><input id="ftDesc" name="desc" value="${esc(fn.desc)}"></div>
      <div class="field falta-oem"><label for="ftOem">Código original</label><input id="ftOem" name="oem" value="${esc(fn.oem)}"></div>
      <div class="field falta-obs"><label for="ftObs">Observação p/ fornecedor <span class="rot-dica">· vai na planilha, escreva em inglês</span></label><input id="ftObs" name="obs" placeholder="ex.: electric, with defroster" value="${esc(fn.obs || '')}"></div>
      <div class="field falta-q"><label for="ftQ">Qtd a cotar</label><input id="ftQ" name="q" inputmode="decimal" value="${esc(fn.q)}"></div>
      <div class="field falta-botao"><button class="btn bo" type="submit">+ Adicionar</button></div>
    </div>
    <p class="dica" style="margin-top:10px">Enter adiciona e o cursor volta pro código, pronto pra próxima peça. A marca vem da aba escolhida lá em cima. Foto: clique no quadrinho ou copie a imagem e cole aqui (Ctrl+V). Código que já foi anotado antes (ou que está em Produtos) preenche o resto sozinho: marca, descrição, original, observação e foto. A descrição fica só aqui (não vai na planilha do fornecedor); o que ele precisa saber vai na observação.</p>
  </form>
  <div class="card">
    <div class="btn-row-h" style="justify-content:space-between;margin-bottom:12px">
      <div class="filtros">${filtros.map(([k, l, c]) => `<button class="filtro" data-a="filtroFalta" data-id="${k}" aria-pressed="${UI.ff === k}">${l} <span class="filtro-n">${c}</span></button>`).join('')}</div>
      <input type="search" id="buscaFaltas" class="busca" placeholder="Procurar código, descrição, original…" value="${esc(UI.fq)}">
    </div>
    ${lista.length ? `<div class="table-wrap"><table class="fichas faltas"><thead><tr><th>Foto</th><th>Código da peça</th><th>Marca</th><th>Descrição</th><th>Código original</th><th>Obs. p/ fornecedor</th><th class="tr">Qtd</th><th>Situação</th><th></th></tr></thead><tbody>${lista.map(linhaFalta).join('')}</tbody></table></div>
      <p class="dica" style="margin-top:8px">Mude direto na tabela: grava sozinho ao sair do campo. Pra pôr foto numa linha, clique no quadrinho dela ou ponha o cursor na linha e cole (Ctrl+V).</p>`
      : `<div class="vazio">${todas.length ? (UI.fm ? 'Nenhuma peça ' + esc(UI.fm) + ' neste filtro.' : 'Nenhuma peça neste filtro.') : 'Nenhuma peça anotada ainda. Escolha a marca na aba e use o quadro acima: código, descrição, código original e quantidade.'}</div>`}
  </div>`;
}

/* ---------- Pedidos ---------- */

// Lista de pedidos: os que vieram da mesma cotação ficam juntos numa linha (BHC-0005 · 3 pedidos); clicar abre.
function blocosPedidos(ps) {
  const out = [], grupos = {};
  ps.forEach(p => {
    if (!p.cot) { out.push({ p }); return; }
    if (!grupos[p.cot]) { grupos[p.cot] = { cot: p.cot, num: p.cotNum, ps: [] }; out.push(grupos[p.cot]); }
    grupos[p.cot].ps.push(p);
  });
  Object.values(grupos).forEach(g => g.ps.sort((a, b) => String(a.num).localeCompare(String(b.num))));
  return out;
}
function linhaPedido(p, filho) {
  const f = fin(p);
  return `<tr class="clicavel${filho ? ' filho' : ''}" data-a="ped" data-id="${esc(p.id)}"><td data-l="Pedido"><b>${esc(p.num)}</b>${p.invoice ? `<span class="td-sub">Invoice ${esc(p.invoice)}</span>` : ''}${atrasado(p) ? '<span class="td-sub"><span class="chip chip-vermelho">atrasado</span></span>' : ''}</td><td data-l="Fornecedor">${esc(fnome(p.fornecedorId))}</td><td data-l="Etapa">${chipEtapa(p.status)}</td><td data-l="Total" class="tr">${fU(f.fob)}</td><td data-l="Falta pagar" class="tr">${f.resta ? fU(f.resta) : '<span class="chip chip-verde">pago</span>'}</td><td data-l="Prazo / chegada" class="num">${p.eta ? 'Chega ' + fD(p.eta) : p.prazoEntrega ? 'Prazo ' + fD(p.prazoEntrega) : '—'}</td><td data-l="Documentos" class="tr">${docsOk(p)}/${DOCS.length}</td></tr>`;
}
function linhaGrupoCot(g, q) {
  const aberto = !!(UI.gp[g.cot] || q), fs = g.ps.map(fin);
  const etapas = [...new Set(g.ps.map(p => etK(p.status)))];
  const resta = fs.reduce((s, f) => s + f.resta, 0), atras = g.ps.some(atrasado);
  return `<tr class="clicavel grupo-cot${aberto ? ' aberto' : ''}" data-a="grupoPed" data-id="${esc(g.cot)}" aria-expanded="${aberto}">
      <td data-l="Cotação"><span class="seta-grupo">${aberto ? '▾' : '▸'}</span><b>${g.num ? rfqNum(g.num) : 'Cotação'}</b><span class="td-sub">${plural(g.ps.length, 'pedido', 'pedidos')}${atras ? ' · <span class="chip chip-vermelho">atrasado</span>' : ''}</span></td>
      <td data-l="Fornecedores">${esc(g.ps.map(p => fcurto(p.fornecedorId)).join(', '))}</td>
      <td data-l="Etapa">${etapas.length === 1 ? chipEtapa(etapas[0]) : '<span class="td-sub">etapas diferentes</span>'}</td>
      <td data-l="Total" class="tr"><b>${fU(fs.reduce((s, f) => s + f.fob, 0))}</b></td>
      <td data-l="Falta pagar" class="tr">${resta ? fU(resta) : '<span class="chip chip-verde">pago</span>'}</td>
      <td data-l="Prazo / chegada"></td><td></td></tr>${aberto ? g.ps.map(p => linhaPedido(p, true)).join('') : ''}`;
}

function vPedidos() {
  if (UI.ped) { const p = PED(UI.ped); if (p) return vPedido(p); UI.ped = null; }
  const filtros = [['ativos', 'Em andamento'], ['todos', 'Todos'], ...ETAPAS];
  const q = UI.q.trim().toLowerCase();
  const ps = S.pedidos
    .filter(p => UI.f === 'todos' || (UI.f === 'ativos' ? p.status !== 'entr' : etK(p.status) === UI.f))
    .filter(p => !q || [p.num, p.pi, p.invoice, fnome(p.fornecedorId), p.bl, p.container, p.duimp, p.cotNum ? rfqNum(p.cotNum) : ''].join(' ').toLowerCase().includes(q))
    .sort((a, b) => (b.data || '').localeCompare(a.data || ''));
  return `${notaExemplos()}
  ${topo('Pedidos', 'Cada pedido junta itens, pagamentos, logística, custo por peça, documentos e garantia.', '<button class="btn blinha" data-a="impPed">📄 Importar pedido do Excel</button><button class="btn bo" data-a="novoPed">+ Novo pedido</button>')}
  <div class="card">
    <div class="btn-row-h" style="justify-content:space-between;margin-bottom:12px">
      <div class="filtros">${filtros.map(([k, l]) => `<button class="filtro" data-a="filtroPed" data-id="${k}" aria-pressed="${UI.f === k}">${ETAPAS.some(e => e[0] === k) ? `<span class="ponto et-${k}"></span>` : ''}${l}</button>`).join('')}</div>
      <input type="search" id="buscaPedidos" class="busca" placeholder="Procurar nº, fornecedor, PI, BL…" value="${esc(UI.q)}">
    </div>
    ${ps.length ? `<div class="table-wrap"><table class="fichas"><thead><tr><th>Pedido</th><th>Fornecedor</th><th>Etapa</th><th class="tr">Total</th><th class="tr">Falta pagar</th><th>Prazo / chegada</th><th class="tr">Documentos</th></tr></thead><tbody>${blocosPedidos(ps).map(b => {
      return b.cot ? linhaGrupoCot(b, q) : linhaPedido(b.p);
    }).join('')}</tbody></table></div>` : `<div class="vazio">${S.pedidos.length ? 'Nenhum pedido neste filtro.' : 'Nenhum pedido ainda. Clique em “+ Novo pedido” ou importe a planilha do pedido.'}</div>`}
  </div>`;
}

function vPedido(p) {
  const f = fin(p), c = custo(p), fo = F(p.fornecedorId) || {}, k = etI(p.status);
  const gs = S.garantias.filter(g => g.pedidoId === p.id), gAb = gs.filter(g => g.status !== 'Encerrada').length;
  const sp = saldoPedido(p), peloEnvio = sp.tem;
  if (UI.aba === 'logistica') UI.aba = 'envios';
  const abas = [
    ['itens', 'Itens', `<span class="chip">${(p.itens || []).length}</span>`],
    ['pagamentos', 'Pagamentos', f.fob ? (f.resta ? `<span class="chip chip-amarelo">falta ${fU(f.resta)}</span>` : '<span class="chip chip-verde">pago</span>') : ''],
    ['envios', 'Envios', sp.tem ? (sp.faltaItens ? `<span class="chip chip-amarelo">falta ${plural(sp.faltaItens, 'item', 'itens')}</span>` : '<span class="chip chip-verde">tudo embarcado</span>') : ''],
    ['custos', 'Custo por peça', ''],
    ['documentos', 'Documentos', `<span class="chip ${docsOk(p) === DOCS.length ? 'chip-verde' : ''}">${docsOk(p)}/${DOCS.length}</span>`],
    ['garantia', 'Garantia', gAb ? `<span class="chip chip-vermelho">${gAb}</span>` : '']
  ];
  if (!abas.some(a => a[0] === UI.aba)) UI.aba = 'itens';
  const etapas = ETAPAS.map(([kk, l], i) => `<span class="${i < k ? 'feita' : i === k ? 'atual' : ''}">${l}${p.datas && p.datas[kk] ? ` <small>${fD(p.datas[kk]).slice(0, 5)}</small>` : ''}</span>`).join('');
  const conteudo = { itens: abaItens, pagamentos: abaPagamentos, envios: abaEnvios, custos: abaCustos, documentos: abaDocumentos, garantia: abaGarantia }[UI.aba](p, f, c);
  const cheg = peloEnvio ? proximaChegada(p) : '';
  const quando = cheg ? ['Chegada prevista', fD(cheg)] : ['Prazo do fornecedor', fD(p.prazoEntrega)];
  const proxManual = !peloEnvio && k < etI('emb') ? ETAPAS[k + 1] : null;
  return `<button class="btn blinha btn-pequeno voltar" data-a="voltar">← Todos os pedidos</button>
  ${topo(`${esc(p.num)} · ${esc(fo.nome || 'Sem fornecedor')}`,
    `Criado em ${fD(p.data)}${p.pi ? ' · PI ' + esc(p.pi) : ''}${p.invoice ? ' · Invoice ' + esc(p.invoice) : ''}${p.por ? ' · última alteração: ' + esc(p.por) : ''}${p.ex ? ' · <span class="chip">exemplo</span>' : ''}`,
    `${proxManual ? `<button class="btn bo" data-a="avanca" data-id="${esc(p.id)}">Avançar para “${proxManual[1]}” →</button>` : ''}
     ${p.status === 'entr' && !sp.faltaUn ? '<span class="chip chip-verde">Pedido recebido</span>' : `<button class="btn ${proxManual ? 'blinha' : 'bo'}" data-a="envDoPedido" data-id="${esc(p.id)}">🚢 Registrar envio</button>`}
     ${peloEnvio ? `<span class="dica" title="Sai do que já foi embarcado e recebido nos envios">${chipEtapa(p.status)}</span>` : `<select id="selEtapa" data-id="${esc(p.id)}" aria-label="Mudar a etapa" style="width:auto">${ETAPAS.filter(([kk]) => ETAPAS_MANUAIS.includes(kk)).map(([kk, l]) => `<option value="${kk}" ${kk === etK(p.status) ? 'selected' : ''}>Etapa: ${l}</option>`).join('')}</select>`}
     <button class="btn blinha" data-a="editPed" data-id="${esc(p.id)}">✏️ Editar dados</button>`)}
  <div class="etapas">${etapas}</div>
  <div class="tiles tiles-mini">
    ${tile('Total ' + esc(p.incoterm || ''), fU(f.fob), plural((p.itens || []).length, 'item', 'itens'))}
    ${tile('Pago', fU(f.pagoU), f.pagoR ? fR(f.pagoR) + ' desembolsados' : 'nada pago ainda')}
    ${tile('Falta pagar', fU(f.resta), f.prox ? 'próximo: ' + fD(f.prox.data) : '', f.resta && f.prox && dias(f.prox.data) < 0 ? 'ruim' : (f.fob && !f.resta ? 'bom' : ''))}
    ${tile('Custo total estimado', fR(c.T('tot')), c.L.length ? 'com impostos e despesas' : 'faltam itens com preço')}
    ${tile(quando[0], quando[1], '')}
  </div>
  <div class="card">
    <div class="abas" role="tablist">${abas.map(([id, l, extra]) => `<button class="aba" role="tab" aria-selected="${UI.aba === id}" data-a="aba" data-id="${id}">${l} ${extra}</button>`).join('')}</div>
    <div style="padding-top:16px;display:flex;flex-direction:column;gap:16px">${conteudo}</div>
  </div>`;
}

function abaItens(p, f) {
  const q = UI.iq.trim().toLowerCase();
  const sp = saldoPedido(p), comEnvio = sp.tem;
  const todos = (p.itens || []).map((i, idx) => ({ i, idx, pr: P(i.produtoId) }));
  const lista = todos.filter(x => !q || [x.pr && x.pr.nome, x.pr && x.pr.sku, x.pr && x.pr.codForn, x.pr && x.pr.oem].join(' ').toLowerCase().includes(q));
  const visiveis = lista.slice(0, UI.in);
  const qtdTotal = soma(p.itens || [], i => N(i.q));
  const prazo = p.prazoEntrega && ['env', 'prod', 'emb', 'embp'].includes(p.status) ? ` <span class="chip ${dias(p.prazoEntrega) < 0 ? 'chip-vermelho' : 'chip-azul'}">${dias(p.prazoEntrega) < 0 ? 'atrasado ' + (-dias(p.prazoEntrega)) + ' d' : 'faltam ' + dias(p.prazoEntrega) + ' d'}</span>` : '';
  return `<div class="btn-row-h" style="justify-content:space-between">
      <input type="search" id="buscaItens" class="busca" placeholder="Procurar item (nome, código, OEM)" value="${esc(UI.iq)}">
      <div class="btn-row-h">
        <button class="btn bo btn-pequeno" data-a="addItem" data-id="${esc(p.id)}">+ Adicionar produto</button>
        <button class="btn blinha btn-pequeno" data-a="impPed" data-id="${esc(p.id)}">📄 Atualizar pelo Excel</button>
        <button class="btn blinha btn-pequeno" data-a="msg" data-id="${esc(p.id)}">✉️ Mensagem ao fornecedor</button>
        <button class="btn blinha btn-pequeno" data-a="planilhaPedido" data-id="${esc(p.id)}">⬇ Planilha</button>
        <button class="btn blinha btn-pequeno" data-a="pcPdf" data-id="${esc(p.id)}">🧾 Pedido de compra (PDF)</button>
      </div>
    </div>
    <p class="dica">Mude a quantidade, o preço ou as alíquotas direto na tabela: grava sozinho ao sair do campo.</p>
    ${todos.length ? `<div class="table-wrap"><table class="fichas"><thead><tr><th>Foto</th><th>Produto</th><th class="tr">Qtd</th>${comEnvio ? '<th class="tr">Enviado</th><th class="tr">Falta</th>' : ''}<th class="tr">Preço unit. (US$)</th><th class="tr">Total (US$)</th><th class="tr">II %</th><th class="tr">IPI %</th><th></th></tr></thead><tbody>${visiveis.map(({ i, idx, pr }) => `<tr>
        <td data-l="Foto">${fotoHtml(pr, true)}</td>
        <td data-l="Produto" style="min-width:200px"><b>${esc(pr ? pr.nome : 'Produto removido')}</b><span class="td-sub">${esc([pr && pr.sku, pr && pr.codForn && pr.codForn !== pr.sku ? 'forn. ' + pr.codForn : '', pr && pr.oem ? 'OEM ' + pr.oem : '', pr && pr.serie, i.cf && (!pr || i.cf !== pr.codForn) ? 'cód. forn. ' + i.cf : ''].filter(Boolean).join(' · '))}</span>${N(i.urg) > 0 ? `<span class="chip chip-urg">URGENTE · ${fQ(N(i.urg))} un. já</span>` : ''}${i.extra ? '<span class="chip chip-azul">item a mais</span>' : ''}</td>
        <td data-l="Qtd" class="tr"><input class="tbl-input" data-it="q" data-idx="${idx}" data-pid="${esc(p.id)}" value="${esc(fQ(N(i.q)))}" inputmode="decimal" aria-label="Quantidade"></td>
        ${comEnvio ? (x => `<td data-l="Enviado" class="tr">${fQ(x ? x.enviada : 0)}</td><td data-l="Falta" class="tr">${x && x.falta ? `<b style="color:var(--bad-txt)">${fQ(x.falta)}</b>` : '<span class="chip chip-verde">ok</span>'}</td>`)(sp.por[i.produtoId]) : ''}
        <td data-l="Preço unit. (US$)" class="tr"><input class="tbl-input" data-it="preco" data-idx="${idx}" data-pid="${esc(p.id)}" value="${N(i.preco) ? esc(nf4.format(N(i.preco))) : ''}" placeholder="0,00" inputmode="decimal" aria-label="Preço unitário"></td>
        <td data-l="Total (US$)" class="tr"><b>${fU(N(i.q) * N(i.preco))}</b></td>
        <td data-l="II %" class="tr"><input class="tbl-input curto" data-it="ii" data-idx="${idx}" data-pid="${esc(p.id)}" value="${esc(fQ(N(i.ii)))}" inputmode="decimal" aria-label="Alíquota de II"></td>
        <td data-l="IPI %" class="tr"><input class="tbl-input curto" data-it="ipi" data-idx="${idx}" data-pid="${esc(p.id)}" value="${esc(fQ(N(i.ipi)))}" inputmode="decimal" aria-label="Alíquota de IPI"></td>
        <td><button class="icon-btn" data-a="rmItem" data-id="${esc(p.id)}" data-idx="${idx}" title="Tirar do pedido" aria-label="Tirar do pedido">✕</button></td>
      </tr>`).join('')}</tbody>
      <tfoot><tr><td></td><td>Total ${esc(p.incoterm || '')}${q ? ' (pedido inteiro)' : ''}</td><td class="tr">${fQ(qtdTotal)}</td>${comEnvio ? `<td class="tr">${fQ(sp.enviadaUn)}</td><td class="tr">${fQ(sp.faltaUn)}</td>` : ''}<td></td><td class="tr">${fU(f.fob)}</td><td></td><td></td><td></td></tr></tfoot></table></div>
      ${lista.length > visiveis.length ? `<p style="text-align:center"><button class="btn blinha" data-a="maisItens">Mostrar mais (${lista.length - visiveis.length} restantes)</button></p>` : ''}
      ${q && !lista.length ? '<div class="vazio">Nenhum item com esse texto.</div>' : ''}`
    : '<div class="vazio">Nenhum item ainda. Clique em “+ Adicionar produto” ou importe a planilha do pedido.</div>'}
    <div><h3 class="card-title">Condições</h3>
      <dl class="kv"><dt>Incoterm</dt><dd>${esc(p.incoterm || '—')}</dd><dt>Pagamento</dt><dd>${esc(p.condPgto || '—')}</dd><dt>Prazo de entrega</dt><dd>${fD(p.prazoEntrega)}${prazo}</dd>${p.obs ? `<dt>Observações</dt><dd>${esc(p.obs)}</dd>` : ''}</dl>
    </div>`;
}

function botaoArquivo(meta, rotulo) {
  return meta && meta.id ? `<button type="button" class="chip chip-verde" style="border:none;cursor:pointer" data-a="verArq" data-id="${esc(meta.id)}" title="${esc(meta.nome || '')}">📎 ${rotulo || 'Comprovante'}</button>` : '';
}

function abaPagamentos(p, f) {
  const pgs = (p.pagamentos || []).slice().sort((a, b) => (a.data || '').localeCompare(b.data || ''));
  const pct = f.fob ? Math.min(100, f.pagoU / f.fob * 100) : 0;
  return `<div class="btn-row-h" style="justify-content:space-between">
      <div style="font-size:.86rem">Pago <b class="num">${fU(f.pagoU)}</b> de <b class="num">${fU(f.fob)}</b> · Falta <b class="num" style="color:${f.resta ? 'var(--bad-txt)' : 'var(--good-txt)'}">${fU(f.resta)}</b></div>
      <button class="btn bo btn-pequeno" data-a="novoPg" data-id="${esc(p.id)}">+ Lançar pagamento</button>
    </div>
    <div><div class="barra"><i style="width:${pct}%"></i></div><p class="dica">${pct.toFixed(0)}% da invoice paga · câmbio médio pago ${fX(f.cm)} · ${fR(f.pagoR)} desembolsados</p></div>
    ${pgs.length ? `<div class="table-wrap"><table class="fichas"><thead><tr><th>Data</th><th>Descrição</th><th>Situação</th><th class="tr">US$</th><th class="tr">Câmbio</th><th class="tr">R$</th><th>Comprovante</th></tr></thead><tbody>${pgs.map(x => `<tr class="clicavel" data-a="editPg" data-id="${esc(p.id)}|${esc(x.id)}">
        <td data-l="Data" class="num">${fD(x.data)}</td><td data-l="Descrição">${esc(x.desc || '—')}</td>
        <td data-l="Situação">${x.pago === 'sim' ? '<span class="chip chip-verde">pago</span>' : `<span class="chip ${dias(x.data) < 0 ? 'chip-vermelho' : 'chip-amarelo'}">${dias(x.data) < 0 ? 'vencido' : 'previsto'}</span>`}</td>
        <td data-l="US$" class="tr">${fU(N(x.usd))}</td><td data-l="Câmbio" class="tr">${x.pago === 'sim' ? fX(N(x.cambio)) : '—'}</td><td data-l="R$" class="tr">${x.pago === 'sim' ? fR(N(x.usd) * N(x.cambio)) : '—'}</td>
        <td data-l="Comprovante">${botaoArquivo(x.comp) || (x.pago === 'sim' ? '<span class="chip chip-amarelo">falta</span>' : '')}</td></tr>`).join('')}</tbody></table></div>`
    : '<div class="vazio">Lance o sinal e o saldo como “previsto” (com a data de vencimento). Quando pagar, abra o pagamento, marque como pago e informe o câmbio do dia.</div>'}`;
}

function abaLogistica(p) {
  const chegada = p.eta && p.status === 'trans' ? ` <span class="chip chip-azul">${dias(p.eta) >= 0 ? 'faltam ' + dias(p.eta) + ' d' : 'passou'}</span>` : '';
  return `<div class="btn-row-h" style="justify-content:flex-end"><button class="btn bo btn-pequeno" data-a="editLog" data-id="${esc(p.id)}">✏️ Editar logística</button></div>
    <dl class="kv">
      <dt>Modal</dt><dd>${esc(p.modal || '—')}</dd>
      <dt>Embarque (ETD)</dt><dd>${fD(p.etd)}</dd>
      <dt>Chegada prevista (ETA)</dt><dd>${fD(p.eta)}${chegada}</dd>
      <dt>BL / AWB</dt><dd>${esc(p.bl || '—')}</dd>
      <dt>Container</dt><dd>${esc(p.container || '—')}</dd>
      <dt>Agente de carga / armador</dt><dd>${esc(p.agente || '—')}</dd>
      <dt>Rastreio</dt><dd>${/^https:\/\//.test(p.rastreio || '') ? `<a href="${esc(p.rastreio)}" target="_blank" rel="noopener noreferrer">Abrir rastreio ↗</a>` : '—'}</dd>
    </dl>`;
}

function abaCustos(p, f, c) {
  const A = S.aj, cr = A.creditos === 'sim';
  const fis = c.r27 ? [['CBS', c.T('cbs')], ['IBS', c.T('ibs')]] : [['PIS-Importação', c.T('pis')], ['COFINS-Importação', c.T('cof')]];
  const partes = [['Mercadoria (câmbio pago + saldo a pagar)', c.T('prod')], ['Frete e seguro internacionais', c.T('frs')], ['Imposto de Importação (II)', c.T('ii')], ['IPI', c.T('ipi')], ...fis, ['ICMS', c.T('icm')], ['Taxa Siscomex', c.T('s')], ['AFRMM', c.T('a')], ['Despesas aduaneiras', c.T('da')], ['Despesas locais (despachante, frete interno…)', c.T('dl')], ['Valores por fora', c.T('pf')]].filter(x => x[1]);
  return `<div class="btn-row-h" style="justify-content:space-between">
      <p class="dica" style="max-width:640px">Regra <b>${c.r27 ? '2027' : '2026'}</b> ${c.r27 ? '(CBS/IBS no lugar de PIS/COFINS; IPI zerado)' : '(PIS/COFINS)'}, pela data ${p.dataDI ? 'da DUIMP (' + fD(p.dataDI) + ')' : 'de hoje'} · câmbio da DUIMP ${fX(c.cDI)}${p.cambioDI ? '' : ' (o de referência, até informar o da DUIMP)'}.</p>
      <div class="btn-row-h"><button class="btn bo btn-pequeno" data-a="editCusto" data-id="${esc(p.id)}">✏️ DUIMP, frete e despesas</button><button class="btn blinha btn-pequeno" data-a="planilhaPedido" data-id="${esc(p.id)}">⬇ Planilha</button></div>
    </div>
    <dl class="kv"><dt>Frete / seguro</dt><dd>${fU(N(p.frete))} / ${fU(N(p.seguro))}</dd><dt>Siscomex</dt><dd>${fR(p.siscomex !== undefined && p.siscomex !== '' ? N(p.siscomex) : N(A.siscomex))}</dd><dt>ICMS</dt><dd>${fQ(p.icms !== undefined && p.icms !== '' ? N(p.icms) : N(A.icms))}%</dd><dt>Despesas</dt><dd>aduaneiras ${fR(N(p.despAd))} · locais ${fR(N(p.despLoc))} · por fora ${fR(N(p.porFora))}</dd></dl>
    ${c.L.length ? `<div class="table-wrap"><table class="fichas"><thead><tr><th>Produto</th><th class="tr">Qtd</th><th class="tr">Preço (US$)</th><th class="tr">Custo por peça</th>${cr ? '<th class="tr">Sem créditos</th>' : ''}<th class="tr">Fator</th></tr></thead><tbody>${c.L.map(x => `<tr><td data-l="Produto">${esc(pnome(x.i.produtoId))}</td><td data-l="Qtd" class="tr">${fQ(x.q)}</td><td data-l="Preço (US$)" class="tr">${fU(N(x.i.preco))}</td><td data-l="Custo por peça" class="tr"><b>${fR(x.un)}</b></td>${cr ? `<td data-l="Sem créditos" class="tr">${fR(x.unL)}</td>` : ''}<td data-l="Fator" class="tr">${fX(x.fator)}</td></tr>`).join('')}</tbody></table></div>
      <p class="dica">Fator = quantos reais custa cada US$ 1 do preço do fornecedor, já com tudo.${cr ? ' “Sem créditos” desconta IPI, PIS/COFINS (ou CBS/IBS) e ICMS que a empresa recupera.' : ''}</p>
      <div style="max-width:560px"><h3 class="card-title">De onde vem o custo</h3><table class="chave-valor"><tbody>${partes.map(([l, v]) => `<tr><td>${l}</td><td class="tr">${fR(v)}</td></tr>`).join('')}</tbody><tfoot><tr><td>Custo total</td><td class="tr">${fR(c.T('tot'))}</td></tr></tfoot></table></div>`
    : '<div class="vazio">Adicione itens com quantidade e preço na aba Itens para ver o custo por peça.</div>'}`;
}

function textoNF(p, c) {
  const fo = F(p.fornecedorId) || {};
  return `Pedido ${p.num} · ${fo.nome || ''}\nDUIMP/DI: ${p.duimp || '—'} de ${fD(p.dataDI)}\nTaxa de câmbio: ${fX(c.cDI)}\nValor aduaneiro: ${fR(c.VA)}\nII: ${fR(c.T('ii'))}\nIPI: ${fR(c.T('ipi'))}\n${c.r27 ? `CBS: ${fR(c.T('cbs'))}\nIBS: ${fR(c.T('ibs'))}` : `PIS: ${fR(c.T('pis'))}\nCOFINS: ${fR(c.T('cof'))}`}\nICMS: ${fR(c.T('icm'))}\nSiscomex: ${fR(c.T('s'))}\nAFRMM: ${fR(c.T('a'))}\nDespesas aduaneiras: ${fR(c.T('da'))}\nCFOP sugerido: 3.102 (revenda) ou 3.101 (industrialização)`;
}

function abaDocumentos(p, f, c) {
  return `<div class="grid2-igual">
    <div><h3 class="card-title">Checklist <span class="chip ${docsOk(p) === DOCS.length ? 'chip-verde' : ''}">${docsOk(p)}/${DOCS.length}</span></h3>
      ${DOCS.map(([kk, l]) => `<label class="check"><input type="checkbox" data-doc="${kk}" data-id="${esc(p.id)}" ${p.docs && p.docs[kk] ? 'checked' : ''}>${l}${kk === 'nf' && p.nf ? ` <span class="chip chip-verde">NF ${esc(p.nf)}</span>` : ''}</label>`).join('')}
    </div>
    <div><h3 class="card-title">Dados para a NF de entrada</h3>
      <pre class="texto" id="textoNF">${esc(textoNF(p, c))}</pre>
      <div class="btn-row-h" style="margin-top:10px"><button class="btn blinha btn-pequeno" data-a="copiar" data-id="textoNF">📋 Copiar dados</button><button class="btn blinha btn-pequeno" data-a="editNF" data-id="${esc(p.id)}">Nº da NF de entrada</button></div>
      <p class="dica" style="margin-top:8px">Os valores vêm da aba Custo por peça. Confira com o despachante antes de emitir.</p>
    </div>
  </div>`;
}

function abaGarantia(p) {
  const gs = S.garantias.filter(g => g.pedidoId === p.id);
  return `<div class="btn-row-h" style="justify-content:flex-end"><button class="btn bo btn-pequeno" data-a="novaGar" data-id="${esc(p.id)}">+ Registrar peça com problema</button></div>
    ${gs.length ? gs.map(g => `<div class="alerta ${g.status === 'Encerrada' ? '' : 'w'}" data-a="editGar" data-id="${esc(g.id)}"><span class="ponto"></span><div><b>${esc(pnome(g.produtoId))}</b> · ${fQ(N(g.qtd))} un · <span class="chip ${g.status === 'Encerrada' ? 'chip-verde' : 'chip-amarelo'}">${esc(g.status)}</span>${N(g.valor) ? ' · crédito ' + fU(N(g.valor)) : ''}<small>${esc(g.defeito)}</small></div></div>`).join('')
    : '<div class="vazio">Nenhuma peça com problema neste pedido.</div>'}`;
}

/* ---------- Fornecedores ---------- */

function rfqDoc(fid) {
  const r = S.rfq.find(x => x.id === fid);
  return r ? JSON.parse(JSON.stringify({ ...r, itens: r.itens || [] })) : { id: fid, fornecedorId: fid, itens: [] };
}

function cartaoFornecedor(f) {
  const ps = S.pedidos.filter(p => p.fornecedorId === f.id);
  const comp = soma(ps, p => soma(p.itens || [], i => N(i.q)));
  const def = soma(S.garantias.filter(g => ps.some(p => p.id === g.pedidoId)), g => N(g.qtd));
  const tot = soma(ps, p => fin(p).fob);
  const late = ps.filter(p => p.prazoEntrega && p.datas && p.datas.emb && p.datas.emb > p.prazoEntrega).length;
  const nCot = S.cotacoes.filter(c => c.fornecedorId === f.id).length;
  const nRfq = rfqDoc(f.id).itens.length;
  const arqs = (f.catalogos || []).filter(c => c.drive);
  return `<div class="cartao">
    <div class="cartao-topo"><h3>${esc(f.apelido || f.nome)}${f.apelido ? `<small>${esc(f.nome)}</small>` : ''}<small>${esc([f.cidade, f.pais].filter(Boolean).join(', '))}</small></h3><button class="btn blinha btn-pequeno" data-a="editForn" data-id="${esc(f.id)}">Editar</button></div>
    <dl class="kv"><dt>Contato</dt><dd>${esc(f.contato || '—')}</dd><dt>E-mail</dt><dd>${f.email ? `<a href="mailto:${esc(f.email)}">${esc(f.email)}</a>` : '—'}</dd><dt>WhatsApp / WeChat</dt><dd>${esc(f.whats || '—')}</dd><dt>Pagamento</dt><dd>${esc(f.condPgto || '—')}</dd><dt>Produção</dt><dd>${f.prazo ? esc(f.prazo) + ' dias' : '—'}${f.incoterm ? ' · ' + esc(f.incoterm) : ''}</dd></dl>
    <div class="mini-tiles"><div><b>${fU(tot)}</b><span>${plural(ps.length, 'pedido', 'pedidos')} · ${plural(nCot, 'cotação', 'cotações')}</span></div><div class="${comp && def / comp > .02 ? 'ruim' : ''}"><b>${comp ? (def / comp * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%' : '—'}</b><span>defeitos · ${plural(late, 'atraso', 'atrasos')}</span></div></div>
    ${f.obs ? `<p class="dica">${esc(f.obs)}</p>` : ''}
    <div><span class="rotulo">Catálogos e arquivos</span>${arqs.length ? arqs.map(c => `<div class="arquivo"><button class="link" data-a="verArq" data-id="${esc(c.id)}">📎 ${esc(c.nome)}</button><span class="muted num">${fD(c.data)} <button class="icon-btn" data-a="delArqForn" data-id="${esc(f.id)}|${esc(c.id)}" title="Remover arquivo" aria-label="Remover arquivo">✕</button></span></div>`).join('') : '<p class="muted" style="margin-top:4px">Nenhum arquivo anexado.</p>'}</div>
    <div class="acoes">
      <button class="btn bo btn-pequeno" data-a="novoPed" data-id="${esc(f.id)}">+ Pedido</button>
      ${nRfq ? `<button class="btn blinha btn-pequeno" data-a="rfqAbrir" data-id="${esc(f.id)}">Lista de cotação (${nRfq})</button>` : ''}
      <button class="btn blinha btn-pequeno" data-a="anexarForn" data-id="${esc(f.id)}">📎 Anexar PDF/foto</button>
      <button class="btn blinha btn-pequeno" data-a="importar" data-id="${esc(f.id)}">📄 Planilha de preços</button>
    </div>
  </div>`;
}

function vFornecedores() {
  const fs = S.fornecedores.slice().sort((a, b) => String(a.nome).localeCompare(String(b.nome)));
  return `${notaExemplos()}
  ${topo('Fornecedores', 'Contatos, condições combinadas, catálogos e o histórico de compras e defeitos de cada um.', '<button class="btn bo" data-a="novoForn">+ Novo fornecedor</button>')}
  ${fs.length ? `<div class="cartoes">${fs.map(cartaoFornecedor).join('')}</div>` : '<div class="vazio">Cadastre o primeiro fornecedor para montar cotações e pedidos.</div>'}`;
}

/* ---------- Produtos e cotações ---------- */

function produtosFiltrados() {
  const q = UI.pq.trim().toLowerCase();
  const toks = q.split(/\s+/).filter(Boolean);
  return S.produtos.filter(p => {
    if (UI.pf && !S.cotacoes.some(c => c.produtoId === p.id && c.fornecedorId === UI.pf) && !S.pedidos.some(o => o.fornecedorId === UI.pf && (o.itens || []).some(i => i.produtoId === p.id))) return false;
    if (!toks.length) return true;
    const txt = [p.nome, p.sku, p.codForn, p.ncm, p.oem, p.serie].join(' ').toLowerCase() + ' ' + normO(p.oem).toLowerCase();
    return toks.every(t => txt.includes(t));
  }).sort((a, b) => String(a.nome).localeCompare(String(b.nome)));
}

function cartaoProduto(p) {
  const cs = S.cotacoes.filter(c => c.produtoId === p.id).sort((a, b) => N(a.preco) - N(b.preco));
  const mx = Math.max(0, ...cs.map(c => N(c.preco))), mn = cs.length ? N(cs[0].preco) : 0;
  const ult = S.pedidos.flatMap(o => (o.itens || []).filter(i => i.produtoId === p.id).map(i => ({ o, i }))).sort((a, b) => (b.o.data || '').localeCompare(a.o.data || ''))[0];
  const cu = ult ? custo(ult.o).L.find(x => x.i.produtoId === p.id) : null;
  return `<div class="cartao">
    <div class="cartao-topo"><div class="cartao-nome">${fotoHtml(p, true)}<h3>${esc(p.nome)}<small>${esc([p.sku || 'sem código', p.codForn && p.codForn !== p.sku ? 'forn. ' + p.codForn : ''].filter(Boolean).join(' · '))}</small></h3></div><button class="btn blinha btn-pequeno" data-a="editProd" data-id="${esc(p.id)}">Editar</button></div>
    <p class="dica">NCM ${esc(p.ncm || '—')} · II ${fQ(N(p.ii))}% · IPI ${fQ(N(p.ipi))}%${p.oem ? '<br>OEM ' + esc(p.oem) : ''}${p.serie ? ' · ' + esc(p.serie) : ''}</p>
    ${cs.length ? `<div class="cmp">${cs.map((c, j) => {
      const vencida = c.validade && dias(c.validade) < 0;
      return `<span class="cmp-nome" data-a="editCot" data-id="${esc(c.id)}" title="${esc(fnome(c.fornecedorId))} · clique para editar">${esc(fcurto(c.fornecedorId))}</span><div class="cmp-trilho ${j === 0 ? 'melhor' : ''}"><i style="width:${mx ? N(c.preco) / mx * 100 : 0}%"></i></div><span class="cmp-valor">${fU(N(c.preco))}${j === 0 && cs.length > 1 ? ' <span class="chip chip-verde">melhor</span>' : j ? ` <span class="muted">+${((N(c.preco) / mn - 1) * 100).toFixed(0)}%</span>` : ''}${vencida ? ' <span class="chip chip-vermelho">vencida</span>' : ''}</span>`;
    }).join('')}</div><p class="dica">${cs.map(c => `${esc(fcurto(c.fornecedorId))}: MOQ ${N(c.moq) ? fQ(N(c.moq)) : '—'}, ${N(c.prazo) ? fQ(N(c.prazo)) + ' dias' : 'prazo —'}`).join(' · ')}</p>` : '<p class="muted">Sem cotações ainda.</p>'}
    ${ult ? `<p class="dica" style="color:var(--dark)">Última compra: <b class="num">${fU(N(ult.i.preco))}</b> em ${esc(ult.o.num)}${cu ? ` · custo final <b class="num">${fR(cu.un)}</b>/peça` : ''}</p>` : ''}
    <div class="acoes"><button class="btn blinha btn-pequeno" data-a="novaCot" data-id="${esc(p.id)}">+ Cotação</button><button class="btn blinha btn-pequeno" data-a="ftDoProduto" data-id="${esc(p.id)}">Pôr na pré-cotação</button></div>
  </div>`;
}

function vProdutos() {
  const lista = produtosFiltrados();
  const vis = lista.slice(0, UI.pn);
  return `${notaExemplos()}
  ${topo('Produtos e cotações', 'O preço de cada fornecedor lado a lado: a barra verde é o mais barato.', '<button class="btn blinha" data-a="importar">📄 Importar planilha de preços</button><button class="btn bo" data-a="novoProd">+ Produto</button>')}
  <div class="btn-row-h">
    <input type="search" id="buscaProdutos" class="busca" placeholder="Nome, código, OEM ou NCM" value="${esc(UI.pq)}" style="max-width:380px">
    <select id="filtroForn" style="width:auto" aria-label="Fornecedor"><option value="">Todos os fornecedores</option>${S.fornecedores.map(f => `<option value="${esc(f.id)}" ${UI.pf === f.id ? 'selected' : ''}>${esc(f.apelido || f.nome)}</option>`).join('')}</select>
    <span class="muted">${plural(lista.length, 'produto', 'produtos')}</span>
  </div>
  ${vis.length ? `<div class="cartoes">${vis.map(cartaoProduto).join('')}</div>${lista.length > vis.length ? `<p style="text-align:center"><button class="btn blinha" data-a="maisProdutos">Mostrar mais (${lista.length - vis.length} restantes)</button></p>` : ''}`
    : `<div class="vazio">${S.produtos.length ? 'Nenhum produto encontrado.' : 'Cadastre os produtos ou importe a planilha de preços do fornecedor.'}</div>`}`;
}

/* ---------- Financeiro ---------- */

function vFinanceiro() {
  const ps = S.pedidos.filter(p => etK(p.status) !== 'rasc' && (p.itens || []).length);
  const linhas = ps.map(p => ({ p, f: fin(p) })).sort((a, b) => b.f.resta - a.f.resta);
  const tot = soma(linhas, r => r.f.fob), pago = soma(linhas, r => r.f.pagoU), resta = soma(linhas, r => r.f.resta);
  const ano = String(new Date().getFullYear());
  const pagos = S.pedidos.flatMap(p => (p.pagamentos || []).filter(x => x.pago === 'sim').map(x => ({ ...x, p }))).sort((a, b) => (b.data || '').localeCompare(a.data || ''));
  const pAno = pagos.filter(x => (x.data || '').startsWith(ano));
  const uAno = soma(pAno, x => N(x.usd)), cmA = uAno ? soma(pAno, x => N(x.usd) * N(x.cambio)) / uAno : 0;
  return `${notaExemplos()}
  ${topo(resta ? esc(fU(resta)) + ' ainda a pagar aos fornecedores' : 'Nada a pagar aos fornecedores', 'Invoices, pagamentos e o câmbio de cada remessa. Pedidos em rascunho não entram.')}
  <div class="tiles">${tile('Total em invoices', fU(tot), plural(linhas.length, 'pedido', 'pedidos'))}${tile('Pago', fU(pago), '')}${tile('Falta pagar', fU(resta), '≈ ' + fR(resta * N(S.aj.cambio)), resta ? 'ruim' : 'bom')}${tile('Câmbio médio pago em ' + ano, fX(cmA), uAno ? fU(uAno) + ' pagos no ano' : 'nenhum pagamento no ano')}</div>
  <div class="card"><h3 class="card-title">Por invoice</h3>${linhas.length ? `<div class="table-wrap"><table class="fichas"><thead><tr><th>Pedido / invoice</th><th>Fornecedor</th><th class="tr">Total</th><th class="tr">Pago</th><th class="tr">Falta</th><th class="tr">Câmbio médio</th><th>Próximo vencimento</th></tr></thead><tbody>${linhas.map(({ p, f }) => `<tr class="clicavel" data-a="ped" data-id="${esc(p.id)}" data-aba="pagamentos"><td data-l="Pedido"><b>${esc(p.num)}</b>${p.invoice ? `<span class="td-sub">${esc(p.invoice)}</span>` : ''}</td><td data-l="Fornecedor">${esc(fnome(p.fornecedorId))}</td><td data-l="Total" class="tr">${fU(f.fob)}</td><td data-l="Pago" class="tr">${fU(f.pagoU)}</td><td data-l="Falta" class="tr">${f.resta ? fU(f.resta) : '<span class="chip chip-verde">quitado</span>'}</td><td data-l="Câmbio médio" class="tr">${fX(f.cm)}</td><td data-l="Próximo vencimento" class="num">${f.prox ? fD(f.prox.data) + (dias(f.prox.data) < 0 ? ' <span class="chip chip-vermelho">vencido</span>' : '') : '—'}</td></tr>`).join('')}</tbody></table></div>` : '<div class="vazio">Sem invoices ainda.</div>'}</div>
  <div class="card"><h3 class="card-title">Pagamentos feitos</h3>${pagos.length ? `<div class="table-wrap"><table class="fichas"><thead><tr><th>Data</th><th>Pedido</th><th class="tr">US$</th><th class="tr">Câmbio do dia</th><th class="tr">R$</th><th>Comprovante</th></tr></thead><tbody>${pagos.slice(0, 60).map(x => `<tr class="clicavel" data-a="editPg" data-id="${esc(x.p.id)}|${esc(x.id)}"><td data-l="Data" class="num">${fD(x.data)}</td><td data-l="Pedido">${esc(x.p.num)}${x.desc ? `<span class="td-sub">${esc(x.desc)}</span>` : ''}</td><td data-l="US$" class="tr">${fU(N(x.usd))}</td><td data-l="Câmbio" class="tr">${fX(N(x.cambio))}</td><td data-l="R$" class="tr">${fR(N(x.usd) * N(x.cambio))}</td><td data-l="Comprovante">${botaoArquivo(x.comp) || '<span class="chip chip-amarelo">falta</span>'}</td></tr>`).join('')}</tbody></table></div>` : '<div class="vazio">Nenhum pagamento registrado.</div>'}</div>`;
}

/* ---------- Garantia ---------- */

function vGarantia() {
  const gs = S.garantias.slice().sort((a, b) => (a.status === 'Encerrada') - (b.status === 'Encerrada') || (b.data || '').localeCompare(a.data || ''));
  const ab = gs.filter(g => g.status !== 'Encerrada');
  return `${notaExemplos()}
  ${topo(ab.length ? `${plural(ab.length, 'problema em aberto', 'problemas em aberto')} · ${fU(soma(ab, g => N(g.valor)))} a recuperar` : 'Nenhuma garantia em aberto', 'Peças com defeito, o que foi pedido ao fornecedor e como terminou.', '<button class="btn bo" data-a="novaGar">+ Registrar peça com problema</button>')}
  <div class="card">${gs.length ? `<div class="table-wrap"><table class="fichas"><thead><tr><th>Data</th><th>Produto</th><th>Pedido</th><th class="tr">Qtd</th><th>Defeito</th><th>Situação</th><th class="tr">Crédito</th></tr></thead><tbody>${gs.map(g => { const p = PED(g.pedidoId); return `<tr class="clicavel" data-a="editGar" data-id="${esc(g.id)}"><td data-l="Data" class="num">${fD(g.data)}</td><td data-l="Produto">${esc(pnome(g.produtoId))}</td><td data-l="Pedido">${esc(p ? p.num : '—')}<span class="td-sub">${esc(p ? fcurto(p.fornecedorId) : '')}</span></td><td data-l="Qtd" class="tr">${fQ(N(g.qtd))}</td><td data-l="Defeito">${esc(g.defeito)}</td><td data-l="Situação"><span class="chip ${g.status === 'Encerrada' ? 'chip-verde' : 'chip-amarelo'}">${esc(g.status)}</span></td><td data-l="Crédito" class="tr">${N(g.valor) ? fU(N(g.valor)) : '—'}</td></tr>`; }).join('')}</tbody></table></div>`
    : '<div class="vazio">Quando chegar peça com problema, registre aqui com o pedido, a quantidade e o defeito.</div>'}</div>`;
}

/* ---------- Ajustes ---------- */

function vAjustes() {
  const temEx = COLS.some(c => S[c].some(x => x.ex));
  return `${topo('Ajustes e alíquotas', 'Valores padrão do cálculo de custo. Cada pedido pode trocar o câmbio, o ICMS e o Siscomex na aba Custo por peça.')}
  <form id="formAjustes" class="card" style="max-width:860px">
    <div class="mb" style="padding:0">${campos([
      { k: 'cambio', l: 'Câmbio de referência (R$ por US$)', t: 'number', h: 'Usado para o que ainda não foi pago. Atualize pelo PTAX do dia.' },
      { k: 'icms', l: 'ICMS padrão (%)', t: 'number', h: 'Calculado “por dentro”. Confirme a alíquota do produto e do estado.' },
      { k: 'pis', l: 'PIS-Importação (%) até 2026', t: 'number' }, { k: 'cofins', l: 'COFINS-Importação (%) até 2026', t: 'number' },
      { k: 'cbs', l: 'CBS (%) a partir de 2027', t: 'number', h: 'Substitui PIS/COFINS em 01/01/2027. Confirme a alíquota de referência.' }, { k: 'ibs', l: 'IBS (%) a partir de 2027', t: 'number', h: '0,1% em 2027 e 2028.' },
      { k: 'siscomex', l: 'Taxa Siscomex por DUIMP (R$)', t: 'number', h: 'R$ 115,67 + R$ 38,56 por adição (1ª e 2ª).' }, { k: 'afrmm', l: 'AFRMM sobre frete marítimo (%)', t: 'number' },
      { k: 'creditos', l: 'A empresa recupera créditos?', t: 'select', o: [['nao', 'Não (ex.: Simples Nacional)'], ['sim', 'Sim (ex.: Lucro Real)']], h: 'Se sim, mostra também o custo sem os impostos recuperáveis.' }
    ], S.aj)}</div>
    <div class="btn-row-h" style="margin-top:16px"><button class="btn bo" type="submit">Salvar ajustes</button></div>
  </form>
  <div class="card" style="max-width:860px"><h3 class="card-title">Dados</h3>
    <p class="dica" style="margin-bottom:12px;color:var(--dark)">Tudo fica no servidor da BH Cabines e só aparece pra quem entra com login que tenha as Importações liberadas. Comprovantes e PDFs ficam numa pasta particular do Google Drive da empresa.</p>
    <div class="btn-row-h">
      <button class="btn bo" type="button" data-a="importarBackup">⬆ Trazer dados do programa antigo</button>
      <button class="btn blinha" type="button" data-a="baixarBackup">⬇ Baixar cópia de segurança</button>
      ${temEx ? '<button class="btn bperigo" type="button" data-a="limpaEx">Limpar exemplos</button>' : ''}
    </div>
  </div>`;
}

/* ---------- Desenhar a tela ---------- */

const TELAS = { painel: vPainel, precotacao: vFaltantes, pedidos: vPedidos, fornecedores: vFornecedores, produtos: vProdutos, financeiro: vFinanceiro, garantia: vGarantia, ajustes: vAjustes };

function contadores() {
  const set = (id, v, cls) => { const e = $('#' + id); e.textContent = v || ''; e.className = 'nav-contador' + (cls ? ' ' + cls : ''); };
  if (!carregado) { set('ctPedidos', ''); set('ctGarantias', ''); set('ctAlertas', ''); set('ctFaltantes', ''); set('ctEnvios', ''); return; }
  set('ctEnvios', ENVIOS().filter(e => e.status !== 'receb').length);
  set('ctFaltantes', FALTAS().filter(x => situ(x) === 'cotar').length);
  set('ctPedidos', S.pedidos.filter(p => p.status !== 'entr').length);
  set('ctGarantias', S.garantias.filter(g => g.status !== 'Encerrada').length, 'alerta');
  set('ctAlertas', alertas().filter(a => a.c === 'r').length, 'alerta');
}

// Guarda qual campo estava com o cursor pra devolver depois de redesenhar.
function lembrarFoco() {
  const ae = document.activeElement;
  if (!ae || !$('#main').contains(ae)) return null;
  let sel = null;
  if (ae.id) sel = '#' + ae.id;
  else if (ae.dataset && ae.dataset.it) sel = `[data-it="${ae.dataset.it}"][data-idx="${ae.dataset.idx}"]`;
  else if (ae.dataset && ae.dataset.ft) sel = `[data-ft="${ae.dataset.ft}"][data-id="${ae.dataset.id}"]`;
  if (!sel) return null;
  let ini = null, fim = null;
  try { ini = ae.selectionStart; fim = ae.selectionEnd; } catch (e) {}
  return { sel, ini, fim };
}
function restaurarFoco(f) {
  if (!f) return;
  const el = document.querySelector(f.sel);
  if (!el) return;
  el.focus();
  try { if (f.ini != null) el.setSelectionRange(f.ini, f.fim); } catch (e) {}
}

function render() {
  const m = $('#main');
  document.querySelectorAll('#nav .nav-item').forEach(a => a.classList.toggle('active', a.dataset.v === UI.v));
  contadores();
  if (!carregado) {
    m.innerHTML = semAcesso
      ? '<div class="card"><h3 class="card-title">Sem acesso</h3><p class="dica" style="color:var(--dark)">Entre no sistema pelo menu principal com um login que tenha as Importações liberadas.</p><div class="btn-row-h" style="margin-top:12px"><a class="btn bo" href="../index.html">Ir pro menu principal</a></div></div>'
      : falhaInicial
        ? '<div class="card"><h3 class="card-title">Não consegui falar com o servidor</h3><p class="dica" style="color:var(--dark)">' + esc(falhaInicial) + '</p><div class="btn-row-h" style="margin-top:12px"><button class="btn bp" data-a="recarregar">Tentar de novo</button> <a class="btn bo" href="../index.html">Ir pro menu principal</a></div></div>'
        : '<div class="card"><p class="muted">Carregando…</p></div>';
    return;
  }
  const foco = lembrarFoco();
  m.innerHTML = (TELAS[UI.v] || vPainel)();
  // No celular a fila de etapas rola de lado: deixa a etapa atual à vista.
  const atual = m.querySelector('.etapas .atual');
  if (atual) { const e = atual.parentElement; e.scrollLeft += atual.getBoundingClientRect().left - e.getBoundingClientRect().left - 40; }
  restaurarFoco(foco);
}

// Atualização que veio de fora (outra pessoa gravou): não redesenha embaixo de quem está digitando.
let renderAdiado = false;
function renderFundo() {
  const ae = document.activeElement;
  const digitando = ae && $('#main').contains(ae) && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) && ae.type !== 'search';
  if (digitando) { renderAdiado = true; return; }
  render();
}
document.addEventListener('focusout', () => { if (renderAdiado) setTimeout(() => { if (renderAdiado) { renderAdiado = false; renderFundo(); } }, 50); });

function route() {
  const h = location.hash.slice(1);
  UI.v = TELAS[h] ? h : 'painel';
  if (UI.v !== 'pedidos') UI.ped = null;
  if (UI.v !== 'cotacoes') UI.cot = null;
  if (UI.v !== 'envios') UI.env = null;
  render();
}
