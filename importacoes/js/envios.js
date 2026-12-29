/* ============================================================================
   CONTROLE DE IMPORTAÇÃO — envios.js
   Envios (container / invoice) ligados aos pedidos.

   Cada envio é um registro da coleção "rfq" com tipo "envio":
     { num, status, datas, modal, container, bl, etd, eta, agente, rastreio, obs,
       duimp, dataDuimp, arqDuimp, nf, dataNf, arqNf, dataReceb,
       linhas: [{ ped, prod, q, inv }] }
   Cada linha diz: deste pedido (ped), deste produto (prod), tantas unidades (q),
   nesta invoice (inv). Um container pode ter linhas de vários pedidos e de
   vários fornecedores.

   O pedido tem o status dele (o que foi pedido) e o envio tem o dele (o caminho
   da carga). Quando o pedido tem peças em algum envio, o status do pedido sai
   sozinho das linhas: Embarcado parcialmente → Embarcado → Recebido
   parcialmente → Recebido.
   ============================================================================ */

const ENV_ETAPAS = [['trans', 'Em trânsito'], ['porto', 'No porto'], ['caminho', 'A caminho da empresa'], ['receb', 'Recebido']];
const envI = k => Math.max(0, ENV_ETAPAS.findIndex(s => s[0] === k));
const envL = k => ENV_ETAPAS[envI(k)][1];
const envK = k => ENV_ETAPAS[envI(k)][0];
const ENVIOS = () => S.rfq.filter(x => x.tipo === 'envio').sort((a, b) => (N(b.num) - N(a.num)));
const ENV = id => S.rfq.find(x => x.id === id && x.tipo === 'envio') || null;
const envNum = n => 'ENV-' + String(N(n)).padStart(4, '0');
const proxNumEnvio = () => ENVIOS().reduce((m, e) => Math.max(m, N(e.num)), 0) + 1;
// Etapas que a pessoa escolhe; as outras saem dos envios.
const ETAPAS_MANUAIS = ['rasc', 'env', 'prod', 'emb', 'entr'];
const ETAPAS_DO_ENVIO = ['embp', 'embt', 'recp'];

function chipEnv(k) {
  return `<span class="chip chip-etapa env-${envK(k)}"><span class="ponto"></span>${esc(envL(k))}</span>`;
}
function tituloEnvio(e) { return envNum(e.num) + (e.container ? ' · ' + e.container : ''); }
function pedidosDoEnvio(e) { return [...new Set((e.linhas || []).map(l => l.ped))].map(PED).filter(Boolean); }
function invoicesDoEnvio(e) { return [...new Set((e.linhas || []).map(l => String(l.inv || '').trim()).filter(Boolean))]; }
function enviosDoPedido(p) { return ENVIOS().filter(e => (e.linhas || []).some(l => l.ped === p.id)).sort((a, b) => N(a.num) - N(b.num)); }
// Preço do produto no pedido (pra somar o valor do envio).
function precoNoPedido(p, prod) { const it = (p && p.itens || []).find(i => i.produtoId === prod); return it ? N(it.preco) : 0; }

// Por produto do pedido: pedida, enviada (em qualquer envio), recebida, falta enviar.
function saldoPedido(p) {
  const m = {};
  const pega = prod => m[prod] || (m[prod] = { prod, pedida: 0, enviada: 0, recebida: 0, envios: [] });
  (p.itens || []).forEach(i => { if (i.produtoId) pega(i.produtoId).pedida += N(i.q); });
  ENVIOS().forEach(e => (e.linhas || []).forEach(l => {
    if (l.ped !== p.id || !l.prod) return;
    const x = pega(l.prod);
    x.enviada += N(l.q);
    if (e.status === 'receb') x.recebida += N(l.q);
    if (!x.envios.includes(e.id)) x.envios.push(e.id);
  }));
  const itens = Object.values(m).map(x => ({ ...x, falta: Math.max(0, x.pedida - x.enviada), aMais: Math.max(0, x.enviada - x.pedida) }));
  const comQ = itens.filter(x => x.pedida > 0);
  return {
    itens, por: m,
    tem: itens.some(x => x.enviada > 0),
    faltaItens: comQ.filter(x => x.falta > 0).length,
    faltaUn: soma(comQ, x => x.falta),
    pedidaUn: soma(comQ, x => x.pedida),
    enviadaUn: soma(comQ, x => Math.min(x.enviada, x.pedida)),
    recebidaUn: soma(comQ, x => Math.min(x.recebida, x.pedida)),
    tudoEnviado: comQ.length > 0 && comQ.every(x => x.enviada >= x.pedida),
    tudoRecebido: comQ.length > 0 && comQ.every(x => x.recebida >= x.pedida),
    algoRecebido: itens.some(x => x.recebida > 0)
  };
}

// Status do pedido pelos envios (null = nenhuma peça embarcada ainda: vale o que a pessoa escolheu).
function statusPelosEnvios(p) {
  const s = saldoPedido(p);
  if (!s.tem) return null;
  return s.tudoRecebido ? 'entr' : s.algoRecebido ? 'recp' : s.tudoEnviado ? 'embt' : 'embp';
}

// Depois de mexer num envio: grava o status novo dos pedidos envolvidos.
function atualizarStatusPedidos(ids) {
  [...new Set(ids)].forEach(id => {
    const p = PED(id); if (!p) return;
    const k = statusPelosEnvios(p);
    if (k) {
      if (k === p.status) return;
      const antes = ETAPAS_MANUAIS.includes(p.status) && p.status !== 'entr' ? p.status : (p.statusAntesEnvio || 'env');
      salvar('pedidos', { ...p, status: k, statusAntesEnvio: antes, datas: { ...(p.datas || {}), [k]: (p.datas && p.datas[k]) || hoje() } });
    } else if (ETAPAS_DO_ENVIO.includes(p.status) || (p.status === 'entr' && p.statusAntesEnvio)) {
      // o envio saiu: o pedido volta pra etapa de antes
      salvar('pedidos', { ...p, status: p.statusAntesEnvio || 'env' });
    }
  });
}

// Chegada prevista do próximo envio do pedido que ainda não chegou.
function proximaChegada(p) {
  const e = enviosDoPedido(p).filter(x => x.status !== 'receb' && x.eta).sort((a, b) => a.eta.localeCompare(b.eta))[0];
  return e ? e.eta : '';
}

/* ---------- Pedidos antigos: a logística que estava no pedido vira um envio ---------- */
// Pedido marcado "Em trânsito", "No porto" ou "Desembaraço" no jeito antigo vira 1 envio
// com todas as peças dele (id fixo: não duplica se dois aparelhos fizerem ao mesmo tempo).
function migrarParaEnvios() {
  const velhos = S.pedidos.filter(p => ['trans', 'porto', 'desemb'].includes(p.status));
  if (!velhos.length) return;
  let n = proxNumEnvio();
  velhos.forEach(p => {
    const id = 'envmig_' + p.id;
    if (!ENV(id)) {
      const por = {};
      (p.itens || []).forEach(i => { if (i.produtoId && N(i.q) > 0) por[i.produtoId] = (por[i.produtoId] || 0) + N(i.q); });
      const st = p.status === 'trans' ? 'trans' : 'porto', d = p.datas || {};
      salvar('rfq', {
        id, tipo: 'envio', num: n++, status: st, criado: hoje(),
        datas: { trans: d.trans || d.emb || p.etd || hoje(), ...(st === 'porto' ? { porto: d.porto || d.desemb || hoje() } : {}) },
        modal: p.modal || 'Marítimo', container: p.container || '', bl: p.bl || '', etd: p.etd || '', eta: p.eta || '', agente: p.agente || '', rastreio: p.rastreio || '',
        duimp: p.duimp || '', dataDuimp: p.dataDI || '',
        linhas: Object.keys(por).map(prod => ({ ped: p.id, prod, q: por[prod], inv: p.invoice || '' }))
      });
    }
    const atual = PED(p.id);
    salvar('pedidos', { ...atual, status: 'emb', statusAntesEnvio: 'emb' });
    atualizarStatusPedidos([p.id]);
  });
  renderFundo();
}

/* ---------- Telas ---------- */

function vEnvios() {
  if (UI.env) { const e = ENV(UI.env); if (e) return vEnvio(e); UI.env = null; }
  const f = UI.ef || 'ativos';
  const filtros = [['ativos', 'A caminho'], ['todos', 'Todos'], ...ENV_ETAPAS];
  const lista = ENVIOS().filter(e => f === 'todos' || (f === 'ativos' ? e.status !== 'receb' : e.status === f));
  return `${topo('Envios', 'Cada envio é um container (ou remessa) com as peças de um ou mais pedidos. O status do pedido sai do que já foi embarcado e recebido.', '<button class="btn bo" data-a="envNovo">+ Novo envio</button>')}
  <div class="card">
    <div class="filtros" style="margin-bottom:12px">${filtros.map(([k, l]) => `<button class="filtro" data-a="envFiltro" data-id="${k}" aria-pressed="${f === k}">${ENV_ETAPAS.some(e => e[0] === k) ? `<span class="ponto env-${k}"></span>` : ''}${l}</button>`).join('')}</div>
    ${lista.length ? `<div class="table-wrap"><table class="fichas"><thead><tr><th>Envio</th><th>Pedidos</th><th class="tr">Peças</th><th>Status</th><th>Chegada / documentos</th></tr></thead><tbody>${lista.map(e => {
      const ps = pedidosDoEnvio(e), ls = e.linhas || [];
      return `<tr class="clicavel" data-a="env" data-id="${esc(e.id)}">
        <td data-l="Envio"><b>${esc(envNum(e.num))}</b><span class="td-sub">${esc([e.container && 'Container ' + e.container, e.bl && 'BL ' + e.bl].filter(Boolean).join(' · ') || 'sem container ainda')}</span>${invoicesDoEnvio(e).length ? `<span class="td-sub">Invoice ${esc(invoicesDoEnvio(e).join(', '))}</span>` : ''}</td>
        <td data-l="Pedidos">${ps.length ? ps.map(p => `<span class="td-sub"><b>${esc(p.num)}</b> · ${esc(fcurto(p.fornecedorId))}</span>`).join('') : '<span class="muted">nenhuma peça ainda</span>'}</td>
        <td data-l="Peças" class="tr">${plural(new Set(ls.map(l => l.ped + '|' + l.prod)).size, 'item', 'itens')}<span class="td-sub">${fQ(soma(ls, l => N(l.q)))} un.</span></td>
        <td data-l="Status">${chipEnv(e.status)}</td>
        <td data-l="Chegada / documentos" class="num">${e.status === 'receb' ? 'Recebido ' + fD(e.dataReceb || (e.datas && e.datas.receb)) : e.eta ? 'Chega ' + fD(e.eta) : '—'}<span class="td-sub">${esc([e.duimp && 'DUIMP ' + e.duimp, e.nf && 'NF ' + e.nf].filter(Boolean).join(' · '))}</span></td></tr>`;
    }).join('')}</tbody></table></div>` : `<div class="vazio">${ENVIOS().length ? 'Nenhum envio neste filtro.' : 'Nenhum envio ainda. Quando o fornecedor mandar a invoice do container, clique em “+ Novo envio” (ou em “🚢 Registrar envio” dentro do pedido).'}</div>`}
  </div>`;
}

function vEnvio(e) {
  const k = envI(e.status), ls = e.linhas || [];
  const ps = pedidosDoEnvio(e);
  const valor = soma(ls, l => N(l.q) * precoNoPedido(PED(l.ped), l.prod));
  const etapas = ENV_ETAPAS.map(([kk, l], i) => `<span class="${i < k ? 'feita' : i === k ? 'atual' : ''}">${l}${e.datas && e.datas[kk] ? ` <small>${fD(e.datas[kk]).slice(0, 5)}</small>` : ''}</span>`).join('');
  const prox = k < ENV_ETAPAS.length - 1 ? ENV_ETAPAS[k + 1] : null;
  const rotuloProx = { porto: '📄 Anexar DUIMP → No porto', caminho: '🧾 Anexar nota fiscal → A caminho da empresa', receb: '✅ Mercadoria recebida' };
  return `<button class="btn blinha btn-pequeno voltar" data-a="envVoltar">← Todos os envios</button>
  ${topo(esc(tituloEnvio(e)), `${invoicesDoEnvio(e).length ? 'Invoice ' + esc(invoicesDoEnvio(e).join(', ')) + ' · ' : ''}${plural(ps.length, 'pedido', 'pedidos')} · ${esc([...new Set(ps.map(p => fcurto(p.fornecedorId)))].join(', ') || 'sem fornecedor ainda')}${e.por ? ' · última alteração: ' + esc(e.por) : ''}`,
    `${prox ? `<button class="btn bo" data-a="envAvanca" data-id="${esc(e.id)}">${rotuloProx[prox[0]]}</button>` : '<span class="chip chip-verde">Envio recebido</span>'}
     <select id="selEnvStatus" data-id="${esc(e.id)}" aria-label="Corrigir o status do envio" style="width:auto">${ENV_ETAPAS.map(([kk, l]) => `<option value="${kk}" ${kk === envK(e.status) ? 'selected' : ''}>Status: ${l}</option>`).join('')}</select>
     <button class="btn blinha" data-a="envEditar" data-id="${esc(e.id)}">✏️ Dados do envio</button>`)}
  <div class="etapas">${etapas}</div>
  <div class="tiles tiles-mini">
    ${tile('Pedidos', ps.length, esc([...new Set(ps.map(p => fcurto(p.fornecedorId)))].join(', ')))}
    ${tile('Peças', plural(new Set(ls.map(l => l.ped + '|' + l.prod)).size, 'item', 'itens'), fQ(soma(ls, l => N(l.q))) + ' unidades')}
    ${tile('Valor das peças', fU(valor), 'pelo preço dos pedidos')}
    ${tile(e.status === 'receb' ? 'Recebido em' : 'Chegada prevista', e.status === 'receb' ? fD(e.dataReceb || (e.datas && e.datas.receb)) : fD(e.eta), e.etd ? 'saiu ' + fD(e.etd) : '')}
  </div>
  <div class="grid2">
    <div class="card"><h3 class="card-title">Transporte</h3>
      <dl class="kv"><dt>Modal</dt><dd>${esc(e.modal || '—')}</dd><dt>Container</dt><dd>${esc(e.container || '—')}</dd><dt>BL / AWB</dt><dd>${esc(e.bl || '—')}</dd>
      <dt>Embarque (ETD)</dt><dd>${fD(e.etd)}</dd><dt>Chegada prevista (ETA)</dt><dd>${fD(e.eta)}</dd><dt>Agente / armador</dt><dd>${esc(e.agente || '—')}</dd>
      <dt>Rastreio</dt><dd>${/^https:\/\//.test(e.rastreio || '') ? `<a href="${esc(e.rastreio)}" target="_blank" rel="noopener noreferrer">Abrir rastreio ↗</a>` : '—'}</dd>${e.obs ? `<dt>Observações</dt><dd>${esc(e.obs)}</dd>` : ''}</dl>
    </div>
    <div class="card"><h3 class="card-title">Documentos do envio</h3>
      <dl class="kv"><dt>DUIMP</dt><dd>${e.duimp ? `<b>${esc(e.duimp)}</b> · ${fD(e.dataDuimp)} ${botaoArquivo(e.arqDuimp, 'DUIMP')}` : '<span class="muted">ainda não (anexar muda para “No porto”)</span>'}</dd>
      <dt>Nota fiscal dos produtos</dt><dd>${e.nf ? `<b>${esc(e.nf)}</b> · ${fD(e.dataNf)} ${botaoArquivo(e.arqNf, 'Nota')}` : '<span class="muted">ainda não (anexar muda para “A caminho da empresa”)</span>'}</dd>
      <dt>Recebimento</dt><dd>${e.status === 'receb' ? fD(e.dataReceb || (e.datas && e.datas.receb)) : '<span class="muted">—</span>'}</dd></dl>
    </div>
  </div>
  <div class="card">
    <div class="btn-row-h" style="justify-content:space-between;margin-bottom:10px"><h3 class="card-title" style="margin:0">Peças neste envio</h3>
      <div class="btn-row-h"><button class="btn bo btn-pequeno" data-a="envPecas" data-id="${esc(e.id)}">+ Peças de um pedido</button><button class="btn bperigo btn-pequeno" data-a="envDel" data-id="${esc(e.id)}">Excluir envio</button></div></div>
    ${ps.length ? ps.map(p => blocoPedidoNoEnvio(e, p)).join('') : '<div class="vazio">Nenhuma peça ainda. Clique em “+ Peças de um pedido” e escolha o pedido e as quantidades que vieram na invoice.</div>'}
  </div>`;
}

function blocoPedidoNoEnvio(e, p) {
  const s = saldoPedido(p);
  const linhas = (e.linhas || []).map((l, i) => ({ l, i })).filter(x => x.l.ped === p.id);
  return `<div class="env-ped">
    <div class="env-ped-topo"><button type="button" class="link-btn em-linha" data-a="ped" data-id="${esc(p.id)}" data-aba="envios"><b>${esc(p.num)}</b></button> · ${esc(fnome(p.fornecedorId))} ${chipEtapa(p.status)}
      ${s.faltaItens ? `<span class="chip chip-amarelo">falta enviar ${plural(s.faltaItens, 'item', 'itens')} · ${fQ(s.faltaUn)} un.</span>` : '<span class="chip chip-verde">pedido todo embarcado</span>'}</div>
    <div class="table-wrap"><table class="fichas"><thead><tr><th>Foto</th><th>Produto</th><th>Invoice</th><th class="tr">Neste envio</th><th class="tr">Pedido</th><th class="tr">Enviado (todos os envios)</th><th></th></tr></thead><tbody>${linhas.map(({ l, i }) => {
      const pr = P(l.prod), x = s.por[l.prod] || { pedida: 0, enviada: 0 };
      return `<tr><td data-l="Foto">${fotoHtml(pr)}</td>
        <td data-l="Produto"><b>${esc(pr ? pr.nome : 'Produto removido')}</b><span class="td-sub">${esc([pr && pr.sku, pr && pr.codForn && 'forn. ' + pr.codForn, pr && pr.oem && 'OEM ' + pr.oem].filter(Boolean).join(' · '))}</span>${!x.pedida ? '<span class="chip chip-vermelho">não está no pedido</span>' : x.enviada > x.pedida ? `<span class="chip chip-vermelho">${fQ(x.enviada - x.pedida)} un. a mais que o pedido</span>` : ''}</td>
        <td data-l="Invoice">${esc(l.inv || '—')}</td>
        <td data-l="Neste envio" class="tr"><input class="tbl-input" data-envq="${esc(e.id)}|${i}" value="${esc(fQ(N(l.q)))}" inputmode="decimal" aria-label="Quantidade neste envio"></td>
        <td data-l="Pedido" class="tr">${fQ(x.pedida)}</td>
        <td data-l="Enviado" class="tr">${fQ(x.enviada)}${x.pedida > x.enviada ? `<span class="td-sub">falta ${fQ(x.pedida - x.enviada)}</span>` : ''}</td>
        <td><button class="icon-btn" data-a="envRmLinha" data-id="${esc(e.id)}|${i}" title="Tirar do envio" aria-label="Tirar do envio">✕</button></td></tr>`;
    }).join('')}</tbody></table></div>
  </div>`;
}

// Aba "Envios" dentro do pedido: o que já saiu, em quais envios, e o que falta.
function abaEnvios(p) {
  const s = saldoPedido(p), es = enviosDoPedido(p);
  const pct = s.pedidaUn ? Math.min(100, s.enviadaUn / s.pedidaUn * 100) : 0;
  const faltam = s.itens.filter(x => x.pedida > 0 && x.falta > 0);
  const antigo = p.bl || p.container || p.eta || p.etd || p.agente;
  return `<div class="btn-row-h" style="justify-content:space-between">
      <div style="font-size:.86rem">Embarcado <b class="num">${fQ(s.enviadaUn)}</b> de <b class="num">${fQ(s.pedidaUn)}</b> un. · Recebido <b class="num">${fQ(s.recebidaUn)}</b> · Falta enviar <b class="num" style="color:${s.faltaUn ? 'var(--bad-txt)' : 'var(--good-txt)'}">${fQ(s.faltaUn)}</b></div>
      <button class="btn bo btn-pequeno" data-a="envDoPedido" data-id="${esc(p.id)}">🚢 Registrar envio</button>
    </div>
    <div><div class="barra"><i style="width:${pct}%"></i></div><p class="dica">${pct.toFixed(0)}% das unidades do pedido já embarcadas</p></div>
    <div><h3 class="card-title">Envios deste pedido</h3>
    ${es.length ? `<div class="table-wrap"><table class="fichas"><thead><tr><th>Envio</th><th>Status</th><th class="tr">Peças deste pedido</th><th>Junto com</th><th>Chegada</th></tr></thead><tbody>${es.map(e => {
      const ls = (e.linhas || []).filter(l => l.ped === p.id), outros = pedidosDoEnvio(e).filter(o => o.id !== p.id);
      return `<tr class="clicavel" data-a="env" data-id="${esc(e.id)}"><td data-l="Envio"><b>${esc(envNum(e.num))}</b><span class="td-sub">${esc([e.container && 'Container ' + e.container, invoicesDoEnvio(e).length && 'Invoice ' + invoicesDoEnvio(e).join(', ')].filter(Boolean).join(' · '))}</span></td>
        <td data-l="Status">${chipEnv(e.status)}</td><td data-l="Peças" class="tr">${plural(ls.length, 'item', 'itens')}<span class="td-sub">${fQ(soma(ls, l => N(l.q)))} un.</span></td>
        <td data-l="Junto com">${outros.length ? outros.map(o => `<span class="td-sub">${esc(o.num)} · ${esc(fcurto(o.fornecedorId))}</span>`).join('') : '<span class="muted">só este pedido</span>'}</td>
        <td data-l="Chegada" class="num">${e.status === 'receb' ? 'Recebido ' + fD(e.dataReceb || (e.datas && e.datas.receb)) : fD(e.eta)}</td></tr>`;
    }).join('')}</tbody></table></div>` : '<div class="vazio">Nenhuma peça deste pedido embarcou ainda. Quando o fornecedor mandar a invoice, clique em “🚢 Registrar envio”.</div>'}</div>
    ${s.tem ? `<div><h3 class="card-title">Falta enviar ${faltam.length ? `<span class="chip chip-amarelo">${plural(faltam.length, 'item', 'itens')} · ${fQ(s.faltaUn)} un.</span>` : '<span class="chip chip-verde">nada</span>'}</h3>
      ${faltam.length ? `<div class="table-wrap"><table class="fichas"><thead><tr><th>Produto</th><th class="tr">Pedido</th><th class="tr">Já enviado</th><th class="tr">Falta</th></tr></thead><tbody>${faltam.map(x => { const pr = P(x.prod); return `<tr><td data-l="Produto"><b>${esc(pr ? pr.nome : 'Produto removido')}</b><span class="td-sub">${esc([pr && pr.sku, pr && pr.codForn && 'forn. ' + pr.codForn].filter(Boolean).join(' · '))}</span></td><td data-l="Pedido" class="tr">${fQ(x.pedida)}</td><td data-l="Já enviado" class="tr">${fQ(x.enviada)}</td><td data-l="Falta" class="tr"><b style="color:var(--bad-txt)">${fQ(x.falta)}</b></td></tr>`; }).join('')}</tbody></table></div>` : '<p class="dica">Todas as peças do pedido já embarcaram.</p>'}</div>` : ''}
    ${antigo ? `<div><h3 class="card-title">Logística anotada no pedido (jeito antigo)</h3><dl class="kv"><dt>BL / container</dt><dd>${esc([p.bl, p.container].filter(Boolean).join(' · ') || '—')}</dd><dt>ETD / ETA</dt><dd>${fD(p.etd)} / ${fD(p.eta)}</dd><dt>Agente</dt><dd>${esc(p.agente || '—')}</dd></dl></div>` : ''}`;
}

// Cartões do painel: um quadro só dos envios (containers).
function cartaoEnvio(e) {
  const ps = pedidosDoEnvio(e);
  const atras = e.status === 'trans' && e.eta && dias(e.eta) < 0;
  return `<button class="kb-card env-card${atras ? ' atrasado' : ''}" data-a="env" data-id="${esc(e.id)}"><b>${esc(envNum(e.num))}</b>${e.container ? `<small>${esc(e.container)}</small>` : ''}<small>${plural(ps.length, 'pedido', 'pedidos')}: ${esc(ps.map(p => p.num).join(', ').replace(/_/g, '_\u200b') || '—')}</small><small>${esc([...new Set(ps.map(p => fcurto(p.fornecedorId)))].join(', '))}</small>${e.status === 'trans' && e.eta ? `<small>Chega ${fD(e.eta)}</small>` : ''}${e.status === 'porto' && e.duimp ? `<small>DUIMP ${esc(e.duimp)}</small>` : ''}${e.status === 'caminho' && e.nf ? `<small>NF ${esc(e.nf)}</small>` : ''}${atras ? '<small class="kb-alerta">⚠ chegada passou</small>' : ''}</button>`;
}
function quadroEnvios() {
  const larg = [];
  const cols = ENV_ETAPAS.map(([k, l]) => {
    const es = ENVIOS().filter(e => envK(e.status) === k && (k !== 'receb' || !(e.datas && e.datas.receb) || dias(e.datas.receb) >= -45));
    larg.push(es.length ? 'minmax(160px,1.6fr)' : 'minmax(110px,1fr)');
    return `<div class="kb-col env-${k}${es.length ? '' : ' kb-col-vazia'}"><div class="kb-head"><span>${l}</span><span class="kb-n">${es.length}</span></div><div class="kb-lane">${es.length ? es.map(cartaoEnvio).join('') : '<div class="kb-vazio">—</div>'}</div></div>`;
  }).join('');
  return `<div class="card"><h3 class="card-title">Envios (containers) <span class="muted" style="text-transform:none;letter-spacing:0;font-weight:500">cada envio mostra de quais pedidos são as peças · DUIMP anexada → No porto · nota fiscal → A caminho da empresa</span></h3>
    <div class="kanban-wrap"><div class="kanban${/kb-card/.test(cols) ? '' : ' kanban-sem-pedidos'}" style="grid-template-columns:${larg.join(' ')}">${cols}</div></div></div>`;
}

/* ---------- Janelas ---------- */

const CAMPOS_TRANSPORTE = [
  { k: 'modal', l: 'Modal', t: 'select', o: ['Marítimo', 'Aéreo', 'Rodoviário'] }, { k: 'container', l: 'Container' },
  { k: 'bl', l: 'BL / AWB' }, { k: 'agente', l: 'Agente de carga / armador' },
  { k: 'etd', l: 'Embarque (ETD)', t: 'date' }, { k: 'eta', l: 'Chegada prevista (ETA)', t: 'date' },
  { k: 'rastreio', l: 'Link de rastreio', t: 'url', h: 'Começando com https://', inteiro: 1 },
  { k: 'obs', l: 'Observações', t: 'textarea', inteiro: 1 }
];

function formDadosEnvio(id) {
  const e = ENV(id); if (!e) return;
  modal({
    titulo: 'Dados do ' + envNum(e.num),
    html: campos(CAMPOS_TRANSPORTE, e),
    salvar: async fd => {
      if (fd.rastreio && !/^https:\/\//.test(fd.rastreio)) throw new Error('O link de rastreio precisa começar com https://');
      salvar('rfq', { ...ENV(id), ...fd }); render();
    }
  });
}

// Pedidos que ainda têm peça pra embarcar (e o pedido pedido, mesmo que não tenha).
function pedidosComSaldo(incluir) {
  return S.pedidos.filter(p => p.id === incluir || (etK(p.status) !== 'rasc' && p.status !== 'entr' && (p.itens || []).length && saldoPedido(p).faltaUn > 0))
    .sort((a, b) => String(a.num).localeCompare(String(b.num)));
}

// Lançar as peças de um pedido num envio (novo ou que já existe).
function formPecasEnvio(envId, pedidoId) {
  const e0 = envId ? ENV(envId) : null;
  const abertos = ENVIOS().filter(e => e.status !== 'receb');
  const ps = pedidosComSaldo(pedidoId);
  if (!ps.length) { toast('Nenhum pedido com peças para embarcar.'); return; }
  const escolhaEnvio = e0 ? `<div class="field inteiro"><label>Envio</label><div><b>${esc(tituloEnvio(e0))}</b> ${chipEnv(e0.status)}</div></div>`
    : `<div class="field inteiro"><label for="envSel">Envio</label><select id="envSel" name="envio"><option value="novo">+ Novo envio (container novo)</option>${abertos.map(e => `<option value="${esc(e.id)}">${esc(tituloEnvio(e))} · ${esc(envL(e.status))} · ${esc(pedidosDoEnvio(e).map(p => p.num).join(', ') || 'sem peças')}</option>`).join('')}</select></div>
      <div id="envNovoCampos" style="display:contents">${campos(CAMPOS_TRANSPORTE.slice(0, 6), { modal: 'Marítimo', etd: hoje() })}</div>`;
  modal({
    titulo: e0 ? 'Peças no ' + envNum(e0.num) : 'Registrar envio',
    larga: true,
    botao: 'Gravar no envio',
    html: `${escolhaEnvio}
      <div class="field"><label for="envPed">Pedido</label><select id="envPed" name="pedido">${ps.map(p => { const s = saldoPedido(p); return `<option value="${esc(p.id)}" ${p.id === pedidoId ? 'selected' : ''}>${esc(p.num)} · ${esc(fcurto(p.fornecedorId))} · falta ${plural(s.faltaItens, 'item', 'itens')}</option>`; }).join('')}</select></div>
      <div class="field"><label for="envInv">Nº da invoice</label><input id="envInv" name="inv" autocomplete="off" placeholder="Ex.: LX-2201"><span class="label-dica">A invoice que o fornecedor mandou com o que estufou.</span></div>
      <div class="inteiro btn-row-h"><span class="dica">Quantidade que veio nesta invoice:</span><button type="button" class="btn blinha btn-pequeno" id="envTudo">Tudo que falta</button><button type="button" class="btn blinha btn-pequeno" id="envZerar">Zerar</button><input type="search" id="envBusca" class="busca" placeholder="Procurar peça" style="margin-left:auto"></div>
      <div class="inteiro" id="envItens" style="max-height:46vh;overflow:auto"></div>`,
    salvar: async fd => {
      const p = PED(fd.pedido); if (!p) throw new Error('Escolha o pedido.');
      const novas = [...document.querySelectorAll('#envItens [data-envadd]')].map(inp => ({ ped: p.id, prod: inp.dataset.envadd, q: N(inp.value), inv: String(fd.inv || '').trim() })).filter(l => l.q > 0);
      if (!novas.length) throw new Error('Informe a quantidade de pelo menos uma peça.');
      let e = e0 ? ENV(e0.id) : (fd.envio && fd.envio !== 'novo' ? ENV(fd.envio) : null);
      if (!e) {
        if (fd.rastreio && !/^https:\/\//.test(fd.rastreio)) throw new Error('O link de rastreio precisa começar com https://');
        e = { tipo: 'envio', num: proxNumEnvio(), status: 'trans', criado: hoje(), datas: { trans: hoje() }, linhas: [],
          modal: fd.modal || 'Marítimo', container: fd.container || '', bl: fd.bl || '', agente: fd.agente || '', etd: fd.etd || '', eta: fd.eta || '' };
      }
      const linhas = JSON.parse(JSON.stringify(e.linhas || []));
      novas.forEach(n => {
        const ja = linhas.find(l => l.ped === n.ped && l.prod === n.prod && String(l.inv || '') === n.inv);
        if (ja) ja.q = N(ja.q) + n.q; else linhas.push(n);
      });
      const s = salvar('rfq', { ...e, linhas });
      atualizarStatusPedidos([p.id]);
      const sp = saldoPedido(PED(p.id));
      toast(plural(novas.length, 'peça gravada', 'peças gravadas') + ' no ' + envNum(s.num) + (sp.faltaItens ? ' · o pedido ainda tem ' + plural(sp.faltaItens, 'item', 'itens') + ' para enviar' : ' · pedido todo embarcado'));
      UI.env = s.id;
      if (location.hash !== '#envios') location.hash = 'envios'; else render();
      scrollTo(0, 0);
    }
  });
  const desenhar = () => {
    const p = PED($('#envPed').value); if (!p) return;
    const s = saldoPedido(p), q = ($('#envBusca').value || '').toLowerCase().split(/\s+/).filter(Boolean);
    const valores = {};
    document.querySelectorAll('#envItens [data-envadd]').forEach(i => { valores[i.dataset.envadd] = i.value; });
    const itens = s.itens.filter(x => x.pedida > 0);
    const linhas = itens.map(x => {
      const pr = P(x.prod), txt = [pr && pr.nome, pr && pr.sku, pr && pr.codForn, pr && pr.oem].join(' ').toLowerCase();
      const oculto = q.length && !q.every(t => txt.includes(t));
      const v = valores[x.prod] != null && $('#envItens').dataset.ped === p.id ? valores[x.prod] : (x.falta ? fQ(x.falta) : '');
      return `<tr${oculto ? ' style="display:none"' : ''}><td data-l="Produto"><b>${esc(pr ? pr.nome : 'Produto removido')}</b><span class="td-sub">${esc([pr && pr.sku, pr && pr.codForn && 'forn. ' + pr.codForn, pr && pr.oem && 'OEM ' + pr.oem].filter(Boolean).join(' · '))}</span></td>
        <td data-l="Pedido" class="tr">${fQ(x.pedida)}</td><td data-l="Já enviado" class="tr">${fQ(x.enviada)}</td><td data-l="Falta" class="tr">${x.falta ? `<b>${fQ(x.falta)}</b>` : '<span class="chip chip-verde">ok</span>'}</td>
        <td data-l="Nesta invoice" class="tr"><input class="tbl-input" data-envadd="${esc(x.prod)}" data-falta="${x.falta}" value="${esc(v)}" inputmode="decimal" aria-label="Quantidade nesta invoice"></td></tr>`;
    }).join('');
    $('#envItens').dataset.ped = p.id;
    $('#envItens').innerHTML = itens.length ? `<table class="fichas"><thead><tr><th>Produto</th><th class="tr">Pedido</th><th class="tr">Já enviado</th><th class="tr">Falta</th><th class="tr">Nesta invoice</th></tr></thead><tbody>${linhas}</tbody></table>` : '<div class="vazio">Este pedido não tem itens com quantidade.</div>';
  };
  desenhar();
  $('#envPed').addEventListener('change', () => { $('#envItens').dataset.ped = ''; desenhar(); });
  $('#envBusca').addEventListener('input', desenhar);
  $('#envTudo').addEventListener('click', () => document.querySelectorAll('#envItens [data-envadd]').forEach(i => { i.value = N(i.dataset.falta) ? fQ(N(i.dataset.falta)) : ''; }));
  $('#envZerar').addEventListener('click', () => document.querySelectorAll('#envItens [data-envadd]').forEach(i => { i.value = ''; }));
  const sel = $('#envSel');
  if (sel) { const mostrar = () => { $('#envNovoCampos').style.display = sel.value !== 'novo' ? 'none' : 'contents'; }; sel.addEventListener('change', mostrar); mostrar(); }
}

// Próximo passo do envio: DUIMP (No porto), nota fiscal (A caminho), recebido.
function avancarEnvio(id) {
  const e = ENV(id); if (!e) return;
  const prox = (ENV_ETAPAS[envI(e.status) + 1] || [])[0];
  if (!prox) return;
  const arquivo = (nome, atual) => `<div class="field inteiro"><label for="envArq">Arquivo (PDF ou foto)</label><input id="envArq" type="file" accept="application/pdf,image/*"><span class="label-dica">${atual ? 'Atual: ' + esc(atual.nome) + '. Enviar outro substitui.' : 'Opcional: pode anexar agora ou depois. Fica no Google Drive da empresa.'}</span></div>`;
  const subir = async (b, atual) => {
    const file = $('#envArq') && $('#envArq').files[0];
    if (!file) return atual || null;
    exigirServidor();
    b.textContent = 'Enviando arquivo…';
    const meta = { ...(await enviarArquivo(file)), drive: true };
    if (atual && atual.drive) api('importacaoExcluirArquivo', { id: atual.id }).catch(() => {});
    return meta;
  };
  const gravar = (mud) => {
    const atual = ENV(id);
    salvar('rfq', { ...atual, ...mud, datas: { ...(atual.datas || {}), [mud.status]: (atual.datas && atual.datas[mud.status]) || hoje() } });
    atualizarStatusPedidos(pedidosDoEnvio(atual).map(p => p.id));
    render();
  };
  if (prox === 'porto') {
    modal({
      titulo: 'DUIMP · ' + tituloEnvio(e), botao: 'Gravar e mudar para “No porto”',
      html: `<p class="dica inteiro">A DUIMP comprova que a mercadoria está no porto. Com ela, o envio passa para <b>No porto</b>.</p>` + campos([{ k: 'duimp', l: 'Nº da DUIMP', r: 1 }, { k: 'dataDuimp', l: 'Data de registro', t: 'date', v: hoje() }], e) + arquivo('DUIMP', e.arqDuimp),
      salvar: async (fd, b) => {
        const arqDuimp = await subir(b, e.arqDuimp);
        gravar({ status: 'porto', duimp: fd.duimp.trim(), dataDuimp: fd.dataDuimp || hoje(), ...(arqDuimp ? { arqDuimp } : {}) });
        // os pedidos do envio ficam com a DUIMP (custo por peça e checklist de documentos)
        pedidosDoEnvio(ENV(id)).forEach(p => {
          const o = { ...p, docs: { ...(p.docs || {}), duimp: true } };
          if (!p.duimp) { o.duimp = fd.duimp.trim(); o.dataDI = fd.dataDuimp || hoje(); }
          salvar('pedidos', o);
        });
        toast(envNum(e.num) + ' no porto');
      }
    });
  } else if (prox === 'caminho') {
    modal({
      titulo: 'Nota fiscal dos produtos · ' + tituloEnvio(e), botao: 'Gravar e mudar para “A caminho da empresa”',
      html: `<p class="dica inteiro">A nota fiscal dos produtos é emitida para tirar a mercadoria do porto. Com ela, o envio passa para <b>A caminho da empresa</b>.</p>` + campos([{ k: 'nf', l: 'Nº da nota fiscal', r: 1 }, { k: 'dataNf', l: 'Data de emissão', t: 'date', v: hoje() }], e) + arquivo('Nota', e.arqNf),
      salvar: async (fd, b) => {
        const arqNf = await subir(b, e.arqNf);
        gravar({ status: 'caminho', nf: fd.nf.trim(), dataNf: fd.dataNf || hoje(), ...(arqNf ? { arqNf } : {}) });
        toast(envNum(e.num) + ' a caminho da empresa');
      }
    });
  } else {
    modal({
      titulo: 'Mercadoria recebida · ' + tituloEnvio(e), botao: 'Marcar como recebido',
      html: `<p class="dica inteiro">As peças deste envio contam como <b>recebidas</b> nos pedidos: ${esc(pedidosDoEnvio(e).map(p => p.num).join(', '))}.</p>` + campos([{ k: 'dataReceb', l: 'Data do recebimento', t: 'date', v: hoje() }], {}),
      salvar: async fd => {
        const atual = ENV(id);
        salvar('rfq', { ...atual, status: 'receb', dataReceb: fd.dataReceb || hoje(), datas: { ...(atual.datas || {}), receb: fd.dataReceb || hoje() } });
        atualizarStatusPedidos(pedidosDoEnvio(atual).map(p => p.id));
        toast(envNum(e.num) + ' recebido');
        render();
      }
    });
  }
}

/* ---------- Ações ---------- */

const A_ENV = {
  env: id => { UI.env = id; if (location.hash !== '#envios') location.hash = 'envios'; else render(); scrollTo(0, 0); },
  envVoltar: () => { UI.env = null; render(); scrollTo(0, 0); },
  envFiltro: id => { UI.ef = id; render(); },
  envNovo: () => formPecasEnvio(null, null),
  envDoPedido: id => formPecasEnvio(null, id),
  envPecas: id => formPecasEnvio(id, null),
  envEditar: id => formDadosEnvio(id),
  envAvanca: id => avancarEnvio(id),
  envRmLinha: v => {
    const [id, i] = v.split('|'), e = ENV(id); if (!e) return;
    const l = (e.linhas || [])[+i]; if (!l) return;
    confirmar('Tirar do envio?', `<b>${esc(pnome(l.prod))}</b> (${fQ(N(l.q))} un. do ${esc((PED(l.ped) || {}).num || 'pedido')}) sai do ${esc(envNum(e.num))}. Volta a contar como “falta enviar” no pedido.`, 'Tirar do envio', async () => {
      const atual = ENV(id);
      salvar('rfq', { ...atual, linhas: (atual.linhas || []).filter((x, k) => k !== +i) });
      atualizarStatusPedidos([l.ped]); render();
    });
  },
  envDel: id => {
    const e = ENV(id); if (!e) return;
    confirmar('Excluir ' + envNum(e.num) + '?', `O envio sai do sistema e as peças dele voltam a contar como “falta enviar” nos pedidos (${esc(pedidosDoEnvio(e).map(p => p.num).join(', ') || 'nenhum')}). Os pedidos continuam.`, 'Excluir envio', async () => {
      const ids = pedidosDoEnvio(e).map(p => p.id);
      excluir('rfq', id); atualizarStatusPedidos(ids); UI.env = null; render();
    });
  }
};

document.addEventListener('change', ev => {
  const t = ev.target;
  if (t.dataset && t.dataset.envq) {
    const [id, i] = t.dataset.envq.split('|'), e = ENV(id); if (!e) return;
    const linhas = JSON.parse(JSON.stringify(e.linhas || []));
    if (!linhas[+i]) return;
    const q = N(t.value);
    if (q <= 0) { t.value = fQ(N(linhas[+i].q)); toast('Para tirar a peça do envio, use o ✕ da linha.'); return; }
    linhas[+i].q = q;
    salvar('rfq', { ...e, linhas });
    atualizarStatusPedidos([linhas[+i].ped]);
    renderSeguro();
    return;
  }
  if (t.id === 'selEnvStatus') {
    const e = ENV(t.dataset.id); if (!e || e.status === t.value) return;
    salvar('rfq', { ...e, status: t.value, datas: { ...(e.datas || {}), [t.value]: (e.datas && e.datas[t.value]) || hoje() } });
    atualizarStatusPedidos(pedidosDoEnvio(e).map(p => p.id));
    toast('Status do envio: ' + envL(t.value));
    render();
  }
});

TELAS.envios = vEnvios;
