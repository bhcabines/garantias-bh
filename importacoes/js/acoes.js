/* ============================================================================
   CONTROLE DE IMPORTAÇÃO — acoes.js
   O que cada botão faz (data-a="..."), as janelas de cadastro, os eventos
   da página e o início (carregar do servidor, conferir mudanças).
   ============================================================================ */

/* ---------- Janela (modal) ---------- */

// o: { titulo, html, salvar(fd, botao) → se der erro, a janela fica aberta, botao, extra, larga, semFoco }
function modal(o) {
  const m = $('#modal');
  m.innerHTML = `<form class="mbox${o.larga ? ' larga' : ''}" id="mform" novalidate>
    <div class="mh"><h3>${esc(o.titulo)}</h3><button type="button" class="mfechar" data-a="fechar" aria-label="Fechar">✕</button></div>
    <div class="mb">${o.html}</div>
    <div class="mf">${o.extra || ''}<span class="espaco"></span><button type="button" class="btn blinha" data-a="fechar">${o.salvar ? 'Cancelar' : 'Fechar'}</button>${o.salvar ? `<button class="btn bo" type="submit" id="mSalvar">${esc(o.botao || 'Salvar')}</button>` : ''}</div>
  </form>`;
  m.classList.add('aberto');
  m.setAttribute('aria-hidden', 'false');
  const form = $('#mform');
  form.onsubmit = async e => {
    e.preventDefault();
    if (!o.salvar) { fecharModal(); return; }
    const faltando = [...form.querySelectorAll('[required]')].find(x => !String(x.value).trim());
    if (faltando) { faltando.focus(); toast('Preencha os campos com *'); return; }
    const fd = Object.fromEntries(new FormData(form));
    const b = $('#mSalvar'), txt = b.textContent;
    b.disabled = true;
    try {
      const r = await o.salvar(fd, b);
      if (r !== false) fecharModal();
    } catch (err) {
      console.error(err);
      toast(err && err.message ? err.message : 'Não foi possível salvar. Tente de novo.');
    } finally {
      if (document.body.contains(b)) { b.disabled = false; b.textContent = txt; }
    }
  };
  if (!o.semFoco) setTimeout(() => { const el = m.querySelector('.mb input:not([type=file]):not([type=checkbox]), .mb select, .mb textarea'); if (el) el.focus(); }, 30);
}
function fecharModal() {
  const m = $('#modal'); m.classList.remove('aberto'); m.setAttribute('aria-hidden', 'true'); m.innerHTML = '';
  if (aoFecharModal) { const fn = aoFecharModal; aoFecharModal = null; fn(); }
}
function confirmar(titulo, texto, botao, fn) {
  modal({ titulo, html: `<p class="inteiro" style="font-size:.88rem;line-height:1.5">${texto}</p>`, botao, semFoco: true, salvar: async () => { await fn(); } });
}
function exigirServidor() {
  if (!servidorPronto || semAcesso) throw new Error('Sem conexão com o servidor agora. Tente de novo em instantes.');
}

const ordenarNome = (a, b) => String(a[1]).localeCompare(String(b[1]));
const opcoesFornecedores = () => [['', 'Selecione…'], ...S.fornecedores.map(f => [f.id, f.apelido ? f.apelido + ' · ' + f.nome : f.nome]).sort(ordenarNome)];
const opcoesPedidos = () => [['', 'Selecione…'], ...S.pedidos.slice().sort((a, b) => (b.data || '').localeCompare(a.data || '')).map(p => [p.id, p.num + ' · ' + fcurto(p.fornecedorId)])];
const opcoesProdutos = pedidoId => {
  const p = pedidoId ? PED(pedidoId) : null;
  const ids = p ? (p.itens || []).map(i => i.produtoId) : S.produtos.map(x => x.id);
  return [['', 'Selecione…'], ...ids.filter(id => P(id)).map(id => [id, pnome(id)]).sort(ordenarNome)];
};
const fotoPequena = pr => FOTOS[pr.id] ? `<img class="foto" src="${FOTOS[pr.id]}" alt="" style="cursor:default">` : '<span class="foto-vazia" style="cursor:default">sem foto</span>';

// Campos numéricos do formulário viram número (vazio continua vazio quando "vazio = padrão").
function numeros(fd, chaves, vazioFica) {
  chaves.forEach(k => { if (k in fd) fd[k] = vazioFica && String(fd[k]).trim() === '' ? '' : N(fd[k]); });
  return fd;
}

/* ---------- Pedido ---------- */

function formPedido(p, fidPadrao) {
  const novo = !p;
  if (novo && !S.fornecedores.length) { toast('Cadastre um fornecedor primeiro'); location.hash = 'fornecedores'; return; }
  const f0 = fidPadrao ? F(fidPadrao) : null;
  p = p || { num: proximoNumero(), data: hoje(), status: 'rasc', incoterm: (f0 && f0.incoterm) || 'FOB', fornecedorId: fidPadrao || '', condPgto: (f0 && f0.condPgto) || '', itens: [], pagamentos: [] };
  modal({
    titulo: novo ? 'Novo pedido' : 'Editar ' + p.num,
    html: campos([
      { k: 'num', l: 'Número do pedido', r: 1 }, { k: 'fornecedorId', l: 'Fornecedor', t: 'select', o: opcoesFornecedores(), r: 1 },
      { k: 'data', l: 'Data do pedido', t: 'date' }, ...(!novo && saldoPedido(p).tem ? [] : [{ k: 'status', l: 'Etapa', t: 'select', o: ETAPAS.filter(([kk]) => ETAPAS_MANUAIS.includes(kk)) }]),
      { k: 'pi', l: 'Nº da proforma (PI)' }, { k: 'invoice', l: 'Nº da invoice' },
      { k: 'incoterm', l: 'Incoterm', t: 'select', o: INCOTERMS }, { k: 'prazoEntrega', l: 'Prazo de entrega do fornecedor', t: 'date', h: 'Quando a mercadoria deve ficar pronta.' },
      { k: 'condPgto', l: 'Condição de pagamento', inteiro: 1, h: 'Ex.: 30% de sinal e 70% antes do embarque' },
      { k: 'obs', l: 'Observações', t: 'textarea', inteiro: 1 }
    ], p) + (novo ? '<p class="dica inteiro">Depois de criar, os produtos entram na aba Itens do pedido (ou pela planilha do pedido).</p>' : ''),
    extra: novo ? '' : `<button type="button" class="btn bperigo" data-a="delPed" data-id="${esc(p.id)}">Excluir pedido</button>`,
    botao: novo ? 'Criar pedido' : 'Salvar',
    salvar: async fd => {
      const atual = novo ? p : PED(p.id) || p;
      const o = { ...atual, ...fd };
      if (fd.status && fd.status !== etK(atual.status)) o.datas = { ...(atual.datas || {}), [fd.status]: (atual.datas && atual.datas[fd.status]) || hoje() };
      if (novo) o.datas = { [fd.status]: hoje() };
      const s = salvar('pedidos', o);
      if (novo) { UI.ped = s.id; UI.aba = 'itens'; UI.iq = ''; location.hash = 'pedidos'; toast('Pedido criado. Agora adicione os produtos.'); }
      render();
    }
  });
  if (novo) {
    // Fornecedor escolhido: traz o incoterm e a condição de pagamento combinados com ele.
    $('#f_fornecedorId').addEventListener('change', e => {
      const f = F(e.target.value); if (!f) return;
      if (f.incoterm) $('#f_incoterm').value = f.incoterm;
      if (f.condPgto && !$('#f_condPgto').value) $('#f_condPgto').value = f.condPgto;
    });
  }
}

function mudarEtapa(pid, k) {
  const p = PED(pid);
  if (!p || etK(p.status) === k) return;
  if (saldoPedido(p).tem) { toast('A etapa deste pedido sai dos envios.'); render(); return; }
  salvar('pedidos', { ...p, status: k, datas: { ...(p.datas || {}), [k]: (p.datas && p.datas[k]) || hoje() } });
  toast('Etapa: ' + etL(k));
  render();
}

function escolherProdutoNoPedido(pid) {
  const p = PED(pid); if (!p) return;
  modal({
    titulo: 'Adicionar produto ao ' + p.num,
    html: `<div class="inteiro"><input type="search" id="buscaEscolha" placeholder="Procure pelo nome, código ou OEM" autocomplete="off"></div>
      <div class="inteiro" id="listaEscolha" style="max-height:52vh;overflow:auto"></div>
      <div class="inteiro btn-row-h"><span class="dica">Não achou?</span><button type="button" class="btn blinha btn-pequeno" data-a="novoProdNoPedido" data-id="${esc(pid)}">+ Cadastrar produto novo</button></div>`
  });
  const desenhar = () => {
    const ped = PED(pid);
    const toks = ($('#buscaEscolha').value || '').toLowerCase().split(/\s+/).filter(Boolean);
    const ja = new Set((ped.itens || []).map(i => i.produtoId));
    const lista = S.produtos.filter(pr => { const t = [pr.nome, pr.sku, pr.codForn, pr.oem].join(' ').toLowerCase() + ' ' + normO(pr.oem).toLowerCase(); return toks.every(x => t.includes(x)); })
      .map(pr => ({ pr, c: ultimaCotacao(pr.id, ped.fornecedorId) }))
      .sort((a, b) => (b.c ? 1 : 0) - (a.c ? 1 : 0) || String(a.pr.nome).localeCompare(String(b.pr.nome)))
      .slice(0, 40);
    $('#listaEscolha').innerHTML = lista.length ? lista.map(({ pr, c }) => `<div class="escolha-produto">${fotoPequena(pr)}<div class="nome"><b>${esc(pr.nome)}</b><span class="td-sub">${esc([pr.sku, pr.oem ? 'OEM ' + pr.oem : ''].filter(Boolean).join(' · '))}${c ? ' · cotação deste fornecedor ' + fU(N(c.preco)) : ''}</span></div>${ja.has(pr.id) ? '<span class="chip chip-verde">no pedido</span>' : `<button type="button" class="btn bo btn-pequeno" data-a="escolherItem" data-id="${esc(pid)}|${esc(pr.id)}">Adicionar</button>`}</div>`).join('')
      : `<div class="vazio">${S.produtos.length ? 'Nenhum produto com esse texto.' : 'Nenhum produto cadastrado ainda.'}</div>`;
  };
  $('#buscaEscolha').addEventListener('input', desenhar);
  desenhar();
}

function adicionarItem(pid, prid) {
  const p = PED(pid), pr = P(prid);
  if (!p || !pr || (p.itens || []).some(i => i.produtoId === prid)) return;
  const c = ultimaCotacao(prid, p.fornecedorId);
  salvar('pedidos', { ...p, itens: [...(p.itens || []), { produtoId: prid, q: Math.max(1, N(c && c.moq)), preco: c ? N(c.preco) : 0, ii: N(pr.ii), ipi: N(pr.ipi) }] });
  render();
}

function mensagemFornecedor(pid) {
  const p = PED(pid), f = F(p.fornecedorId) || {}, fb = fin(p);
  const t = `PURCHASE ORDER ${p.num}\nDate: ${fD(p.data)}\nTo: ${f.nome || ''}${f.contato ? ' – Attn. ' + f.contato : ''}\n\nItems:\n${(p.itens || []).map((i, j) => { const pr = P(i.produtoId) || {}; return `${j + 1}. ${pr.sku ? pr.sku + ' – ' : ''}${pr.nome || ''}${pr.oem ? ' (OEM ' + pr.oem + ')' : ''}\n   Qty: ${N(i.q)}  x  US$ ${nf2.format(N(i.preco))}  =  US$ ${nf2.format(N(i.q) * N(i.preco))}`; }).join('\n')}\n\nTOTAL ${p.incoterm || 'FOB'}: US$ ${nf2.format(fb.fob)}\nPayment terms: ${p.condPgto || f.condPgto || 'to be confirmed'}\nRequired ready date: ${fD(p.prazoEntrega)}\n\nPlease confirm with a Proforma Invoice (PI) showing HS codes, net/gross weight and packing details.\nThank you!`;
  janelaMensagem('Mensagem para ' + (f.nome || 'o fornecedor'), t, f, 'Purchase Order ' + p.num);
}

function janelaMensagem(titulo, texto, f, assunto) {
  const ph = String(f.whats || '').replace(/\D/g, '');
  modal({
    titulo, larga: true,
    html: `<pre class="texto inteiro" id="textoMsg">${esc(texto)}</pre><p class="dica inteiro">${f.email || ph ? 'Copie e cole no e-mail ou WhatsApp, ou use os botões abaixo.' : 'Cadastre o e-mail ou o WhatsApp do fornecedor para mandar direto daqui.'}</p>`,
    extra: `<button type="button" class="btn blinha" data-a="copiar" data-id="textoMsg">📋 Copiar</button>${ph ? `<a class="btn blinha" href="https://wa.me/${ph}?text=${encodeURIComponent(texto)}" target="_blank" rel="noopener noreferrer">WhatsApp</a>` : ''}${f.email ? `<a class="btn blinha" href="mailto:${esc(f.email)}?subject=${encodeURIComponent(assunto)}&body=${encodeURIComponent(texto)}">E-mail</a>` : ''}`
  });
}

/* ---------- Pagamentos ---------- */

function formPagamento(pid, x) {
  const p = PED(pid);
  const pg = x || { data: hoje(), pago: 'nao', usd: fin(p).resta || '' };
  modal({
    titulo: x ? 'Pagamento · ' + p.num : 'Lançar pagamento · ' + p.num,
    html: campos([
      { k: 'desc', l: 'Descrição', h: 'Ex.: sinal 30%, saldo 70%', inteiro: 1 },
      { k: 'pago', l: 'Situação', t: 'select', o: [['nao', 'Previsto (ainda não pago)'], ['sim', 'Pago']] },
      { k: 'data', l: 'Data (vencimento ou pagamento)', t: 'date', r: 1 },
      { k: 'usd', l: 'Valor (US$)', t: 'number', r: 1 },
      { k: 'cambio', l: 'Câmbio do dia do pagamento', t: 'number', h: 'Obrigatório quando pago. Vem no contrato de câmbio.' }
    ], pg) + `<div class="field inteiro"><label for="pgArq">Comprovante (PDF ou foto)</label><input id="pgArq" type="file" accept="application/pdf,image/*"><span class="label-dica">${pg.comp ? 'Atual: ' + esc(pg.comp.nome) + '. Enviar outro substitui.' : 'Até 10 MB. Pode anexar agora ou depois. Fica no Google Drive da empresa.'}</span></div>`,
    extra: x ? `<button type="button" class="btn bperigo" data-a="delPg" data-id="${esc(pid)}|${esc(x.id)}">Excluir</button>${pg.comp ? botaoArquivo(pg.comp, 'Ver comprovante') : ''}` : '',
    salvar: async (fd, b) => {
      numeros(fd, ['usd', 'cambio']);
      if (!fd.usd) throw new Error('Informe o valor em US$');
      if (fd.pago === 'sim' && !fd.cambio) throw new Error('Informe o câmbio do dia do pagamento');
      let comp = pg.comp || null;
      const file = $('#pgArq').files[0];
      if (file) {
        exigirServidor();
        b.textContent = 'Enviando comprovante…';
        const antigo = comp;
        comp = { ...(await enviarArquivo(file)), drive: true };
        if (antigo && antigo.drive) api('importacaoExcluirArquivo', { id: antigo.id }).catch(() => {});
      }
      const atual = PED(pid);
      const ls = (atual.pagamentos || []).filter(q => q.id !== pg.id);
      ls.push({ ...pg, ...fd, id: pg.id || uid(), ...(comp ? { comp } : {}) });
      salvar('pedidos', { ...atual, pagamentos: ls });
      render();
    }
  });
}

async function verArquivo(id) {
  modal({ titulo: 'Arquivo', larga: true, html: '<div class="inteiro" id="arqCaixa"><p class="muted">Abrindo arquivo…</p></div>' });
  try {
    exigirServidor();
    const a = await urlDoArquivo(id);
    const caixa = $('#arqCaixa'); if (!caixa) return;
    $('#mform .mh h3').textContent = a.nome;
    caixa.innerHTML = (/^image\//.test(a.tipo) ? `<img class="foto-grande" src="${a.url}" alt="${esc(a.nome)}">`
      : `<iframe src="${a.url}" title="${esc(a.nome)}" style="width:100%;height:68vh;border:1px solid var(--border);border-radius:10px;background:#fff"></iframe>`) +
      `<div class="btn-row-h" style="margin-top:10px"><a class="btn blinha btn-pequeno" href="${a.url}" download="${esc(a.nome)}">⬇ Baixar</a><a class="btn blinha btn-pequeno" href="${a.url}" target="_blank" rel="noopener">Abrir em nova aba ↗</a></div>`;
  } catch (err) {
    const caixa = $('#arqCaixa'); if (caixa) caixa.innerHTML = `<p class="texto-ruim">${esc(err.message)}</p>`;
  }
}

/* ---------- Logística, custos, NF ---------- */

function formLogistica(pid) {
  const p = PED(pid);
  modal({
    titulo: 'Logística · ' + p.num,
    html: campos([
      { k: 'modal', l: 'Modal', t: 'select', o: ['Marítimo', 'Aéreo', 'Rodoviário'] }, { k: 'status', l: 'Etapa', t: 'select', o: ETAPAS },
      { k: 'etd', l: 'Embarque (ETD)', t: 'date' }, { k: 'eta', l: 'Chegada prevista (ETA)', t: 'date' },
      { k: 'bl', l: 'BL / AWB' }, { k: 'container', l: 'Container' },
      { k: 'agente', l: 'Agente de carga / armador' }, { k: 'rastreio', l: 'Link de rastreio', t: 'url', h: 'Começando com https://' }
    ], p),
    salvar: async fd => {
      if (fd.rastreio && !/^https:\/\//.test(fd.rastreio)) throw new Error('O link de rastreio precisa começar com https://');
      const atual = PED(pid);
      const o = { ...atual, ...fd };
      if (fd.status !== etK(atual.status)) o.datas = { ...(atual.datas || {}), [fd.status]: hoje() };
      salvar('pedidos', o); render();
    }
  });
}

function formCustos(pid) {
  const p = PED(pid);
  modal({
    titulo: 'DUIMP, frete e despesas · ' + p.num,
    html: campos([
      { k: 'dataDI', l: 'Data de registro da DUIMP/DI', t: 'date', h: 'A partir de 01/01/2027 vale CBS/IBS.' }, { k: 'duimp', l: 'Nº da DUIMP/DI' },
      { k: 'cambioDI', l: 'Câmbio da DUIMP (R$/US$)', t: 'number', h: 'Vazio = câmbio de referência (' + fX(N(S.aj.cambio)) + ')' },
      { k: 'frete', l: 'Frete internacional (US$)', t: 'number' }, { k: 'seguro', l: 'Seguro internacional (US$)', t: 'number' },
      { k: 'siscomex', l: 'Taxa Siscomex (R$)', t: 'number', h: 'Vazio = ' + fR(N(S.aj.siscomex)) },
      { k: 'icms', l: 'ICMS deste pedido (%)', t: 'number', h: 'Vazio = ' + fQ(N(S.aj.icms)) + '%' },
      { k: 'despAd', l: 'Despesas aduaneiras (R$)', t: 'number', h: 'Capatazia, armazenagem: entram na base do ICMS' },
      { k: 'despLoc', l: 'Despesas locais (R$)', t: 'number', h: 'Despachante, frete interno, honorários' },
      { k: 'porFora', l: 'Valores por fora (R$)', t: 'number', h: 'Outros custos sem documento' }
    ], p),
    salvar: async fd => {
      numeros(fd, ['cambioDI', 'siscomex', 'icms'], true);
      numeros(fd, ['frete', 'seguro', 'despAd', 'despLoc', 'porFora']);
      salvar('pedidos', { ...PED(pid), ...fd }); render();
    }
  });
}

function formNF(pid) {
  const p = PED(pid);
  modal({
    titulo: 'NF de entrada · ' + p.num,
    html: campos([{ k: 'nf', l: 'Número da NF de entrada' }, { k: 'nfData', l: 'Data de emissão', t: 'date' }], p),
    salvar: async fd => { const atual = PED(pid); salvar('pedidos', { ...atual, ...fd, docs: { ...(atual.docs || {}), nf: !!fd.nf || !!(atual.docs && atual.docs.nf) } }); render(); }
  });
}

/* ---------- Garantia ---------- */

function formGarantia(g, pidPadrao) {
  const novo = !g;
  g = g || { pedidoId: pidPadrao || '', data: hoje(), status: 'Aberta', qtd: 1 };
  if (novo && !S.pedidos.length) { toast('Registre a garantia a partir de um pedido: cadastre o pedido primeiro'); return; }
  modal({
    titulo: novo ? 'Peça com problema' : 'Garantia · ' + pnome(g.produtoId),
    html: campos([
      { k: 'pedidoId', l: 'Pedido', t: 'select', o: opcoesPedidos(), r: 1 }, { k: 'produtoId', l: 'Produto', t: 'select', o: opcoesProdutos(g.pedidoId), r: 1 },
      { k: 'qtd', l: 'Quantidade com problema', t: 'number', r: 1 }, { k: 'data', l: 'Data', t: 'date' },
      { k: 'defeito', l: 'Defeito encontrado', t: 'textarea', inteiro: 1, r: 1 },
      { k: 'status', l: 'Situação', t: 'select', o: GAR_STATUS }, { k: 'valor', l: 'Crédito esperado (US$)', t: 'number' },
      { k: 'solucao', l: 'Solução combinada', t: 'textarea', inteiro: 1 }
    ], g),
    extra: novo ? '' : `<button type="button" class="btn bperigo" data-a="delGar" data-id="${esc(g.id)}">Excluir</button>`,
    salvar: async fd => { numeros(fd, ['qtd', 'valor']); salvar('garantias', { ...g, ...fd }); render(); }
  });
  // Produto: só os itens do pedido escolhido.
  $('#f_pedidoId').addEventListener('change', e => {
    const sel = $('#f_produtoId'), atual = sel.value;
    sel.innerHTML = opcoesProdutos(e.target.value).map(([v, l]) => `<option value="${esc(v)}" ${v === atual ? 'selected' : ''}>${esc(l)}</option>`).join('');
  });
}

/* ---------- Fornecedores ---------- */

function formFornecedor(f) {
  modal({
    titulo: f ? 'Editar fornecedor' : 'Novo fornecedor',
    html: campos([
      { k: 'nome', l: 'Empresa', r: 1 }, { k: 'apelido', l: 'Apelido', h: 'Como vocês chamam este fornecedor' },
      { k: 'pais', l: 'País', v: 'China' }, { k: 'cidade', l: 'Cidade' },
      { k: 'contato', l: 'Contato' }, { k: 'email', l: 'E-mail', t: 'email' },
      { k: 'whats', l: 'WhatsApp / WeChat', h: 'Com o código do país, ex.: 86 138…' }, { k: 'site', l: 'Site / loja' },
      { k: 'condPgto', l: 'Condição de pagamento', h: 'Ex.: 30% sinal, 70% antes do embarque' }, { k: 'incoterm', l: 'Incoterm usual', t: 'select', o: INCOTERMS },
      { k: 'prazo', l: 'Prazo de produção (dias)', t: 'number' }, { k: 'obs', l: 'Observações', t: 'textarea', inteiro: 1 }
    ], f || {}),
    extra: f ? `<button type="button" class="btn bperigo" data-a="delForn" data-id="${esc(f.id)}">Excluir</button>` : '',
    salvar: async fd => { numeros(fd, ['prazo']); salvar('fornecedores', { ...(f ? F(f.id) || f : {}), ...fd }); render(); }
  });
}

function anexarNoFornecedor(fid) {
  try { exigirServidor(); } catch (err) { toast(err.message); return; }
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'application/pdf,image/*'; inp.multiple = true;
  inp.onchange = async () => {
    const novos = [];
    for (const file of inp.files) {
      try { toast('Enviando ' + file.name + '…'); novos.push({ ...(await enviarArquivo(file)), drive: true }); }
      catch (err) { console.error(err); toast(file.name + ': ' + err.message); }
    }
    if (!novos.length) return;
    const f = F(fid);
    salvar('fornecedores', { ...f, catalogos: [...(f.catalogos || []), ...novos] });
    toast(plural(novos.length, 'arquivo anexado', 'arquivos anexados'));
    render();
  };
  inp.click();
}

/* ---------- Produtos, fotos e cotações ---------- */

function formProduto(p, aoCriar) {
  modal({
    titulo: p ? 'Editar produto' : 'Novo produto',
    html: campos([
      { k: 'nome', l: 'Descrição', r: 1, inteiro: 1 }, { k: 'sku', l: 'Código / SKU' }, { k: 'codForn', l: 'Código no fornecedor' },
      { k: 'oem', l: 'Número OEM (original)', h: 'Vários? Separe com /' }, { k: 'serie', l: 'Aplicação / modelo', h: 'Ex.: Volvo FH, MB Axor' },
      { k: 'ncm', l: 'NCM', h: '8 dígitos; define II, IPI e licenças' }, { k: 'un', l: 'Unidade', v: 'pç' },
      { k: 'ii', l: 'Alíquota II (%)', t: 'number' }, { k: 'ipi', l: 'Alíquota IPI (%)', t: 'number' },
      { k: 'obs', l: 'Especificação / observações', t: 'textarea', inteiro: 1 }
    ], p || {}),
    extra: p ? `<button type="button" class="btn bperigo" data-a="delProd" data-id="${esc(p.id)}">Excluir</button>` : '',
    salvar: async fd => {
      numeros(fd, ['ii', 'ipi']);
      const s = salvar('produtos', { ...(p ? P(p.id) || p : {}), ...fd });
      if (!p && aoCriar) aoCriar(s);
      render();
    }
  });
}

function escolherFoto(pid) {
  try { exigirServidor(); } catch (err) { toast(err.message); return; }
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'image/*';
  inp.onchange = async () => {
    const file = inp.files[0]; if (!file) return;
    try {
      toast('Enviando foto…');
      await salvarFotos([{ id: pid, foto: await reduzirFoto(file, 320) }]);
      fecharModal(); toast('Foto salva'); render();
    } catch (err) { console.error(err); toast('Não consegui salvar a foto: ' + err.message); }
  };
  inp.click();
}

function formCotacao(c, produtoId) {
  if (!S.fornecedores.length) { toast('Cadastre um fornecedor primeiro'); return; }
  c = c || { produtoId, data: hoje(), fornecedorId: UI.pf || '' };
  modal({
    titulo: (c.id ? 'Cotação · ' : 'Nova cotação · ') + ((P(c.produtoId) || {}).nome || ''),
    html: campos([
      { k: 'fornecedorId', l: 'Fornecedor', t: 'select', o: opcoesFornecedores(), r: 1 }, { k: 'preco', l: 'Preço unitário (US$)', t: 'number', r: 1 },
      { k: 'moq', l: 'Quantidade mínima (MOQ)', t: 'number' }, { k: 'prazo', l: 'Prazo de produção (dias)', t: 'number' },
      { k: 'data', l: 'Data da cotação', t: 'date' }, { k: 'validade', l: 'Válida até', t: 'date' },
      { k: 'obs', l: 'Observações', t: 'textarea', inteiro: 1 }
    ], c),
    extra: c.id ? `<button type="button" class="btn bperigo" data-a="delCot" data-id="${esc(c.id)}">Excluir</button>` : '',
    salvar: async fd => {
      numeros(fd, ['preco', 'moq', 'prazo']);
      if (!(fd.preco > 0)) throw new Error('Informe o preço');
      salvar('cotacoes', { ...c, ...fd }); render();
    }
  });
}

/* ---------- Pré-cotação (lista de peças faltantes) ---------- */

function pedirImagem() {
  return new Promise(ok => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/*';
    inp.onchange = () => ok(inp.files[0] || null);
    inp.click();
  });
}

async function fotoNaFalta(id, blob) {
  try {
    exigirServidor();
    toast('Enviando foto…');
    const foto = await reduzirFoto(blob, 320), x = S.rfq.find(r => r.id === id);
    // Linha com código: a foto fica no cadastro da peça (continua lá mesmo se a linha sair da lista).
    if (x && String(x.cod || '').trim()) {
      guardarPeca(x);
      await salvarFotos([{ id: pecaId(x.cod), foto }].concat(FOTOS[id] ? [{ id, foto: '' }] : []));
    } else await salvarFotos([{ id, foto }]);
    toast('Foto salva');
    renderSeguro();
  } catch (err) { console.error(err); toast('Não consegui salvar a foto: ' + err.message); }
}

async function fotoDaPecaNova(blob) {
  try { fotoNova = await reduzirFoto(blob, 320); renderSeguro(); toast('Foto pronta: vai junto com a peça quando clicar em Adicionar'); }
  catch (err) { toast(err.message); }
}

const mesmoCodigo = (a, b) => String(a || '').trim().toUpperCase() === String(b || '').trim().toUpperCase();

async function anotarFalta() {
  const cod = $('#ftCod').value.trim(), marca = $('#ftMarca').value.trim(), oem = $('#ftOem').value.trim(), obs = $('#ftObs').value.trim(), q = $('#ftQ').value.trim();
  const desc = $('#ftDesc').value.trim() || cod;
  if (!desc) { toast('Escreva a descrição (ou o código) da peça'); $('#ftDesc').focus(); return; }
  const dup = cod && FALTAS().find(x => situ(x) !== 'ok' && mesmoCodigo(x.cod, cod));
  if (dup) { toast(`O código ${cod} já está na lista${N(dup.q) ? ' (qtd ' + fQ(N(dup.q)) + ')' : ''}. Mude a quantidade lá.`); $('#ftCod').focus(); return; }
  const novo = salvar('rfq', { tipo: 'falta', cod, marca, desc, oem, obs, q: q === '' ? '' : N(q), situ: 'cotar', ts: Date.now(), criado: hoje(), pid: UI.fnPid || '', envios: [], cat: 1 });
  guardarPeca(novo);
  const foto = fotoNova, auto = UI.fnAuto || {};
  const marcaProx = UI.fm || (auto.marca !== undefined ? auto.marcaAntes : marca);
  UI.fn = { cod: '', marca: marcaProx, desc: '', oem: '', obs: '', q: '' }; UI.fnPid = ''; UI.fnAuto = {}; UI.fnFoto = ''; fotoNova = '';
  if (UI.fm && marca !== UI.fm) toast(`Anotada em ${marca} (está em outra aba)`);
  if (UI.ff !== 'todos' && UI.ff !== 'abertos' && UI.ff !== 'cotar') UI.ff = 'abertos';
  render();
  $('#ftCod').focus();
  if (foto) {
    try { exigirServidor(); await salvarFotos([{ id: cod ? pecaId(cod) : novo.id, foto }]); renderSeguro(); }
    catch (err) { console.error(err); toast('A peça foi anotada, mas a foto não subiu: ' + err.message); }
  }
}

// Código digitado que já existe em Produtos: traz descrição, código original e foto.
// Guarda (ou atualiza) o cadastro da peça pelo código. soSeFaltar: não mexe se já existe.
function guardarPeca(x, soSeFaltar) {
  const cod = String(x.cod || '').trim(); if (!cod) return null;
  const id = pecaId(cod), a = S.rfq.find(r => r.id === id);
  if (a && soSeFaltar) return a;
  const novo = { id, tipo: 'peca', cod, marca: normMarca(x.marca), desc: x.desc || '', oem: x.oem || '', obs: x.obs || '', pid: x.pid || (a && a.pid) || '' };
  if (a && ['cod', 'marca', 'desc', 'oem', 'obs', 'pid'].every(k => (a[k] || '') === novo[k])) return a;
  return salvar('rfq', novo);
}
function apagarPeca(cod) {
  const id = pecaId(cod);
  if (S.rfq.some(r => r.id === id)) excluir('rfq', id);
  if (FOTOS[id] && servidorPronto) salvarFotos([{ id, foto: '' }]).catch(() => {});
}
// Linhas anotadas antes do cadastro existir: entram no cadastro uma vez (com a foto).
let catalogando = false;
async function catalogarPecas() {
  if (catalogando || !carregado || !fotosProntas || !servidorPronto || semAcesso) return;
  const velhas = FALTAS().filter(x => !x.cat).sort((a, b) => (b.ts || 0) - (a.ts || 0));
  if (!velhas.length) return;
  catalogando = true;
  try {
    const fotos = [];
    velhas.forEach(x => {
      if (String(x.cod || '').trim()) {
        const id = pecaId(x.cod);
        guardarPeca(x, true);
        if (FOTOS[x.id] && !FOTOS[id] && !fotos.some(f => f.id === id)) fotos.push({ id, foto: FOTOS[x.id] });
      }
      salvar('rfq', { ...x, cat: 1 });
    });
    if (fotos.length) await salvarFotos(fotos);
    renderFundo();
  } catch (e) { console.error(e); } finally { catalogando = false; }
}

// Código digitado no quadro: se a peça já foi anotada antes (ou está em Produtos), preenche o resto sozinho.
// Só mexe em campo vazio ou que ele mesmo preencheu; se o código mudar, desfaz o que preencheu.
function completarPeloCodigo(cod) {
  const pc = pecaDe(cod);
  const p = cod ? S.produtos.find(p => mesmoCodigo(p.sku, cod) || mesmoCodigo(p.codForn, cod)) : null;
  const fonte = pc ? { desc: pc.desc || '', oem: pc.oem || '', obs: pc.obs || '', marca: normMarca(pc.marca) } : p ? { desc: p.nome || '', oem: p.oem || '' } : {};
  const auto = UI.fnAuto || (UI.fnAuto = {});
  [['desc', '#ftDesc'], ['oem', '#ftOem'], ['obs', '#ftObs']].forEach(([k, sel]) => {
    const el = $(sel); if (!el) return;
    const meu = auto[k] !== undefined && el.value === auto[k];
    if (fonte[k] && (!el.value.trim() || meu)) { el.value = fonte[k]; auto[k] = fonte[k]; UI.fn[k] = fonte[k]; }
    else if (!fonte[k] && meu) { el.value = ''; UI.fn[k] = ''; delete auto[k]; }
  });
  const m = $('#ftMarca');
  if (m && fonte.marca) { if (auto.marca === undefined) auto.marcaAntes = m.value; m.value = fonte.marca; auto.marca = fonte.marca; UI.fn.marca = fonte.marca; }
  else if (m && auto.marca !== undefined) { if (m.value === auto.marca) { m.value = auto.marcaAntes; UI.fn.marca = auto.marcaAntes; } delete auto.marca; delete auto.marcaAntes; }
  UI.fnPid = p ? p.id : (pc && pc.pid) || '';
  // a foto do quadro mudou (achou/perdeu a peça): redesenha pra mostrar
  const chave = (pc && FOTOS[pc.id] ? pc.id : '') + '|' + UI.fnPid;
  if (chave !== (UI.fnFoto || '|')) { UI.fnFoto = chave; if (!fotoNova) renderSeguro(); }
}

function excluirFalta(id) {
  excluir('rfq', id);
  if (FOTOS[id] && servidorPronto) salvarFotos([{ id, foto: '' }]).catch(() => {});
}

function faltaDoProduto(prid) {
  const pr = P(prid); if (!pr) return;
  const ja = FALTAS().find(x => situ(x) !== 'ok' && (x.pid === prid || (pr.sku && mesmoCodigo(x.cod, pr.sku))));
  if (ja) { toast('Esta peça já está na pré-cotação'); return; }
  modal({
    titulo: 'Pôr na pré-cotação',
    html: `<p class="inteiro" style="font-size:.86rem"><b>${esc(pr.nome)}</b>${pr.sku ? ' · ' + esc(pr.sku) : ''}${pr.oem ? ' · original ' + esc(pr.oem) : ''}</p>` +
      campos([{ k: 'marca', l: 'Marca', t: 'select', o: MARCAS, v: UI.fm || 'Diversos' }, { k: 'q', l: 'Quantidade a cotar', t: 'number', h: 'Pode deixar vazio' }], {}),
    botao: 'Pôr na lista',
    salvar: async fd => {
      const novo = salvar('rfq', { tipo: 'falta', cod: pr.sku || '', marca: normMarca(fd.marca), desc: pr.nome || pr.sku, oem: pr.oem || '', q: String(fd.q).trim() === '' ? '' : N(fd.q), situ: 'cotar', ts: Date.now(), criado: hoje(), pid: prid, envios: [], cat: 1 });
      guardarPeca(novo);
      toast('Na pré-cotação');
      render();
    }
  });
}

// Janela pra pôr foto: primeiro oferece colar (Ctrl+V, botão direito → Colar ou arrastar); procurar arquivo é a segunda opção.
// alvo: id da linha da pré-cotação, ou '' pra peça que ainda vai ser anotada.
function janelaFoto(alvo, titulo) {
  modal({
    titulo: titulo || 'Pôr foto',
    html: `<div class="inteiro">
      <div class="zona-colar" id="zonaColar" contenteditable="true" spellcheck="false" data-alvo="${esc(alvo)}" role="textbox" aria-label="Cole a imagem aqui">
        <b>Cole a imagem aqui</b><span>Ctrl+V &nbsp;·&nbsp; ou botão direito → Colar &nbsp;·&nbsp; ou arraste a foto pra cá</span></div>
      <p class="dica" style="text-align:center;margin-top:10px">Copie a foto de onde ela estiver (site, WhatsApp, e-mail: botão direito → Copiar imagem) e cole aqui.</p></div>`,
    extra: '<button type="button" class="btn blinha" data-a="ftProcurar">📁 Procurar arquivo</button>',
    semFoco: true
  });
  const z = $('#zonaColar');
  z.focus();
  z.addEventListener('beforeinput', e => e.preventDefault());   // é só pra colar: não deixa digitar nem apagar o texto
  z.addEventListener('dragover', e => { e.preventDefault(); z.classList.add('sobre'); });
  z.addEventListener('dragleave', () => z.classList.remove('sobre'));
  z.addEventListener('drop', e => {
    e.preventDefault(); z.classList.remove('sobre');
    const f = [...((e.dataTransfer && e.dataTransfer.files) || [])].find(x => /^image\//.test(x.type));
    if (f) usarFoto(alvo, f); else toast('Isso não é uma imagem');
  });
}
function usarFoto(alvo, blob) {
  fecharModal();
  if (alvo) fotoNaFalta(alvo, blob); else fotoDaPecaNova(blob);
}

function zoomFalta(id) {
  const x = S.rfq.find(r => r.id === id); if (!x) return;
  const src = fotoDaFalta(x);
  if (!src) { janelaFoto(id, 'Foto · ' + (x.desc || x.cod || 'peça')); return; }
  modal({
    titulo: x.desc || x.cod || 'Foto',
    html: `<div class="inteiro"><img class="foto-grande" src="${src}" alt="Foto"></div>`,
    extra: `<button type="button" class="btn blinha" data-a="ftFotoTrocar" data-id="${esc(id)}">Trocar foto</button><button type="button" class="btn bperigo" data-a="ftFotoTirar" data-id="${esc(id)}">Tirar foto</button>`
  });
}

function formPlanilhaCotacao() {
  const todasAbertas = FALTAS().filter(x => situ(x) !== 'ok').sort((a, b) => (a.ts || 0) - (b.ts || 0));
  if (!todasAbertas.length) { toast('Anote as peças na pré-cotação primeiro'); return; }
  const ms = MARCAS.filter(m => todasAbertas.some(x => daMarca(x, m)));
  const iniciais = ms.includes(UI.fm) ? [UI.fm] : ms;
  const grupos = sel => { const abertas = todasAbertas.filter(x => sel.includes(marcaDe(x))); return { abertas, aCotar: abertas.filter(x => situ(x) === 'cotar') }; };
  const g0 = grupos(iniciais);
  const nCotar = m => todasAbertas.filter(x => daMarca(x, m) && situ(x) === 'cotar').length;
  const fs_ = S.fornecedores.slice().sort((a, b) => String(a.apelido || a.nome).localeCompare(String(b.apelido || b.nome), 'pt-BR'));
  modal({
    titulo: 'Planilha de cotação',
    botao: 'Gerar planilha',
    html: `<div class="field inteiro"><span class="rotulo">Marcas que vão na planilha</span>
        <div class="marcas-check">${ms.map(m => `<label class="check"><input type="checkbox" name="mc_${m}" ${iniciais.includes(m) ? 'checked' : ''}> <b>${m}</b> <span class="filtro-n">${nCotar(m)} a cotar · ${todasAbertas.filter(x => daMarca(x, m)).length} em aberto</span></label>`).join('')}</div>
        ${ms.length > 1 ? '<button type="button" class="link-btn" id="mcTodas">Marcar todas</button>' : ''}</div>` +
      campos([
        { k: 'quais', l: 'Quais peças', t: 'select', o: [['cotar', `Só as “A cotar” (${g0.aCotar.length})`], ['abertos', `Todas em aberto (${g0.abertas.length})`]], v: g0.aCotar.length ? 'cotar' : 'abertos' }
      ], {}) +
      (fs_.length ? `<div class="field inteiro"><span class="rotulo">Vai pra quais fornecedores? <span class="rot-dica">· só pra registrar aqui; o nome não sai na planilha</span></span>
        <div class="marcas-check">${fs_.map(f => `<label class="check"><input type="checkbox" name="fo_${esc(f.id)}"> ${esc(f.apelido || f.nome)}</label>`).join('')}</div></div>` : '') +
      `<label class="check inteiro"><input type="checkbox" name="marcar" checked> Depois de gerar, marcar essas peças como “Em cotação”</label>
      <p class="dica inteiro">A planilha é genérica (sem o nome do fornecedor), pra mandar a quantos quiser. Sai em inglês, numa folha só, separada em blocos por marca (cada bloco com o nome da marca em cima). Cada peça vai com foto, código, marca, código original, a observação pro fornecedor e quantidade (a descrição em português não vai). As colunas amarelas são pro fornecedor preencher: o código dele, preço unitário (US$), prazo e observações. O resto da planilha vai travado (senha pra destravar: BHCabines).</p>`,
    salvar: async (fd, b) => {
      const sel = ms.filter(m => fd['mc_' + m]);
      if (!sel.length) throw new Error('Marque pelo menos uma marca.');
      const g = grupos(sel), linhas = fd.quais === 'cotar' ? g.aCotar : g.abertas;
      if (!linhas.length) throw new Error(fd.quais === 'cotar' ? 'Nenhuma peça “A cotar” nessas marcas. Escolha “Todas em aberto”.' : 'Nenhuma peça em aberto nessas marcas.');
      b.textContent = 'Montando a planilha…';
      const para = fs_.filter(f => fd['fo_' + f.id]);
      // cada planilha gerada vira uma cotação com número (BHC-0001…), pra comparar as respostas depois
      const cot = novaCotacao(linhas, sel);
      try { await baixarPlanilhaCotacao(linhas, sel.length < ms.length ? sel : null, cot.num); }
      catch (err) { excluir('rfq', cot.id); throw err; }
      firmarNumero(cot.num);
      if (fd.marcar) linhas.forEach(x => {
        const a = S.rfq.find(r => r.id === x.id); if (!a) return;
        const envios = (a.envios || []).filter(e => !para.some(f => f.id === e.f)).concat(para.map(f => ({ f: f.id, d: hoje(), c: cot.num })));
        salvar('rfq', { ...a, situ: a.situ === 'ok' ? 'ok' : 'cotando', envios, rfq: cot.num });
      });
      toast(`${rfqNum(cot.num)}: planilha com ${plural(linhas.length, 'peça', 'peças')} (${sel.join(', ')}) baixada${para.length && fd.marcar ? ' · registrada pra ' + para.map(f => f.apelido || f.nome).join(', ') : ''}`);
      render();
    }
  });
  // Marcou/desmarcou marca: as contagens de “Quais peças” acompanham.
  const atualizar = () => {
    const g = grupos(ms.filter(m => $(`#mform [name="mc_${m}"]`).checked)), q = $('#f_quais');
    q.options[0].textContent = `Só as “A cotar” (${g.aCotar.length})`;
    q.options[1].textContent = `Todas em aberto (${g.abertas.length})`;
    const bt = $('#mcTodas'); if (bt) bt.textContent = [...document.querySelectorAll('#mform [name^="mc_"]')].every(c => c.checked) ? 'Desmarcar todas' : 'Marcar todas';
  };
  $('#mform .marcas-check').addEventListener('change', atualizar); atualizar();
  const bt = $('#mcTodas'); if (bt) bt.addEventListener('click', () => { const cs = [...document.querySelectorAll('#mform [name^="mc_"]')], tudo = cs.every(c => c.checked); cs.forEach(c => { c.checked = !tudo; }); atualizar(); });
}

/* ---------- Lista de cotação antiga (por fornecedor) ---------- */

function rfqJanela(fid) {
  const f = F(fid), r = rfqDoc(fid);
  modal({
    titulo: 'Lista de cotação · ' + (f.apelido || f.nome), larga: true,
    html: r.itens.length ? `<div class="inteiro table-wrap"><table class="fichas"><thead><tr><th>Código</th><th>Peça</th><th>OEM</th><th class="tr">Qtd</th><th></th></tr></thead><tbody>${r.itens.map((x, i) => `<tr><td data-l="Código"><b>${esc(x.c || '—')}</b></td><td data-l="Peça">${esc(x.e)}${x.s ? `<span class="td-sub">${esc(x.s)}</span>` : ''}</td><td data-l="OEM" style="overflow-wrap:anywhere">${esc(x.o || '—')}</td><td data-l="Qtd" class="tr"><input class="tbl-input" data-rq="${esc(fid)}|${i}" value="${esc(x.q === '' || x.q == null ? '' : fQ(N(x.q)))}" placeholder="qtd" inputmode="decimal" aria-label="Quantidade"></td><td><button type="button" class="icon-btn" data-a="rfqDel" data-id="${esc(fid)}|${i}" aria-label="Tirar da lista">✕</button></td></tr>`).join('')}</tbody></table></div>
      <p class="dica inteiro">Monte a mensagem, mande ao fornecedor e, quando ele responder, lance os preços: viram cotações em Produtos.</p>`
      : '<div class="vazio inteiro">Lista vazia. Em 🔩 Produtos e cotações, use “Pôr na lista de cotação” nos produtos que quer cotar com este fornecedor.</div>',
    extra: r.itens.length ? `<button type="button" class="btn bperigo" data-a="rfqLimpa" data-id="${esc(fid)}">Limpar lista</button><button type="button" class="btn blinha" data-a="rfqMsg" data-id="${esc(fid)}">✉️ Mensagem pedindo cotação</button><button type="button" class="btn bo" data-a="rfqPreco" data-id="${esc(fid)}">Lançar preços recebidos</button>` : ''
  });
}

function rfqMensagem(fid) {
  const f = F(fid), r = rfqDoc(fid);
  const t = `REQUEST FOR QUOTATION\nDate: ${fD(hoje())}\nTo: ${f.nome}${f.contato ? ' – Attn. ' + f.contato : ''}\n\nPlease quote your best FOB price (USD), MOQ and production lead time for the items below:\n\n${r.itens.map((x, i) => `${i + 1}. ${x.c ? x.c + ' – ' : ''}${x.e}${x.o ? ' – OEM ' + x.o : ''}\n   Qty: ${N(x.q) || 'please advise MOQ'}`).join('\n')}\n\nPlease also inform packing details (carton size, pcs/carton, gross weight), HS code and quotation validity.\nThank you!`;
  janelaMensagem('Pedido de cotação · ' + (f.apelido || f.nome), t, f, 'Request for quotation');
}

function rfqLancarPrecos(fid) {
  const f = F(fid), r = rfqDoc(fid);
  modal({
    titulo: 'Preços de ' + (f.apelido || f.nome), larga: true,
    html: `<p class="inteiro" style="font-size:.86rem">Preencha o que o fornecedor respondeu. Peças sem preço continuam na lista.</p>
      <div class="inteiro linhas-precos">${r.itens.map((x, i) => `<div class="linha-preco"><div><b>${esc(x.c || x.e)}</b><span class="td-sub">${esc(x.c ? x.e : '')}</span></div><input name="pr${i}" inputmode="decimal" placeholder="US$ unit." aria-label="Preço"><input name="mq${i}" inputmode="numeric" placeholder="MOQ" aria-label="MOQ"><input name="pz${i}" inputmode="numeric" placeholder="Prazo (dias)" aria-label="Prazo"></div>`).join('')}</div>` +
      campos([{ k: 'validade', l: 'Cotação válida até', t: 'date' }], {}),
    botao: 'Lançar preços',
    salvar: async fd => {
      let n = 0;
      const resta = [];
      r.itens.forEach((x, i) => {
        const pr = money(fd['pr' + i]);
        if (!(pr > 0)) { resta.push(x); return; }
        const oems = String(x.o || '').split('/').map(normO).filter(o => o.length >= 4);
        let p = (x.pid && P(x.pid)) || S.produtos.find(p => x.c && p.sku === x.c) || (oems.length ? S.produtos.find(p => p.oem && String(p.oem).split('/').map(normO).some(o => oems.includes(o))) : null);
        if (!p) p = salvar('produtos', { nome: x.e || x.c, sku: x.c, oem: x.o, serie: x.s, un: 'pç' });
        const c = S.cotacoes.find(c => c.produtoId === p.id && c.fornecedorId === fid);
        salvar('cotacoes', { ...(c || {}), produtoId: p.id, fornecedorId: fid, preco: pr, moq: N(fd['mq' + i]) || (c && c.moq) || '', prazo: N(fd['pz' + i]) || (c && c.prazo) || '', data: hoje(), validade: fd.validade || '', obs: 'Resposta da lista de cotação' });
        n++;
      });
      salvar('rfq', { ...r, itens: resta });
      toast(`${plural(n, 'preço lançado', 'preços lançados')} em Produtos e cotações`);
      render();
    }
  });
}

/* ---------- Trazer dados do programa antigo / cópia de segurança ---------- */

function formTrazerBackup() {
  let dados = null;
  const limpar = (d, semEx) => {
    const out = {};
    COLS.forEach(c => { out[c] = (Array.isArray(d[c]) ? d[c] : []).filter(x => x && typeof x === 'object' && /^[A-Za-z0-9_-]{1,80}$/.test(String(x.id || ''))).filter(x => !(semEx && x.ex)).map(x => JSON.parse(JSON.stringify(x))); });
    // Fotos, catálogos e comprovantes do programa antigo ficaram nele (endereços que só funcionam lá).
    out.produtos.forEach(p => { delete p.foto; delete p.catImg; });
    out.fornecedores.forEach(f => { f.catalogos = (f.catalogos || []).filter(c => c.drive); delete f.catalogoArq; delete f.catalogoItens; });
    out.pedidos.forEach(p => { (p.pagamentos || []).forEach(x => { if (x.comp && !x.comp.drive) delete x.comp; }); });
    return out;
  };
  const resumo = () => {
    const el = $('#bkResumo'); if (!el) return;
    if (!dados) { el.innerHTML = ''; return; }
    const semEx = $('#bkSemEx').checked, o = limpar(dados, semEx);
    const nEx = COLS.reduce((s, c) => s + (Array.isArray(dados[c]) ? dados[c].filter(x => x && x.ex).length : 0), 0);
    const ja = COLS.reduce((s, c) => s + o[c].filter(x => S[c].some(y => y.id === x.id)).length, 0);
    el.innerHTML = `Vão entrar: <b>${o.fornecedores.length}</b> fornecedores, <b>${o.produtos.length}</b> produtos, <b>${o.cotacoes.length}</b> cotações, <b>${o.pedidos.length}</b> pedidos, <b>${o.garantias.length}</b> garantias e <b>${o.rfq.length}</b> listas de cotação.` +
      (semEx && nEx ? `<br>${plural(nEx, 'exemplo fica', 'exemplos ficam')} de fora.` : '') +
      (ja ? `<br><span class="texto-aviso">${plural(ja, 'registro já existe aqui e vai', 'registros já existem aqui e vão')} ser substituídos pela versão do arquivo.</span>` : '') +
      (dados.fotos ? `<br>Inclui ${Object.keys(dados.fotos).length} fotos de produtos.` : '<br>As fotos dos produtos não vêm junto: importe de novo a planilha do pedido (com as fotos) no pedido.');
  };
  modal({
    titulo: 'Trazer dados do programa antigo', larga: true,
    html: `<div class="inteiro dica" style="color:var(--dark);font-size:.84rem;line-height:1.55">No programa antigo, abra <b>Ajustes</b> e clique em <b>“Copiar backup (JSON)”</b>. Depois cole aqui embaixo, ou escolha o arquivo .json (serve também a cópia de segurança baixada deste programa).</div>
      <div class="field inteiro"><label for="bkTexto">Colar o backup</label><textarea id="bkTexto" style="min-height:110px;font-family:ui-monospace,Consolas,monospace;font-size:.75rem" placeholder='{"fornecedores":[...], "produtos":[...], ...}'></textarea></div>
      <div class="field"><label for="bkArq">Ou escolher o arquivo</label><input id="bkArq" type="file" accept=".json,application/json,text/plain"></div>
      <div class="field" style="justify-content:flex-end;gap:8px"><label class="check" style="border:0;padding:4px 0"><input type="checkbox" id="bkSemEx" checked> Deixar de fora os exemplos</label><label class="check" style="border:0;padding:4px 0"><input type="checkbox" id="bkAjustes"> Trazer também o câmbio e as alíquotas</label></div>
      <p class="resumo-importacao inteiro" id="bkResumo"></p>`,
    botao: 'Trazer dados',
    salvar: async (fd, b) => {
      if (!dados) throw new Error('Cole o backup ou escolha o arquivo');
      const o = limpar(dados, $('#bkSemEx').checked);
      const total = COLS.reduce((s, c) => s + o[c].length, 0);
      if (!total) throw new Error('Não achei nenhum registro nesse backup');
      COLS.forEach(c => o[c].forEach(x => salvar(c, x)));
      if ($('#bkAjustes').checked && dados.aj) {
        try { exigirServidor(); await salvarAjustes(dados.aj); } catch (err) { toast('Câmbio e alíquotas não foram: ' + err.message); }
      }
      if (dados.fotos && servidorPronto) {
        b.textContent = 'Enviando fotos…';
        const lista = Object.entries(dados.fotos).filter(([id, f]) => /^[A-Za-z0-9_-]{1,80}$/.test(id) && /^data:image\//.test(String(f))).map(([id, foto]) => ({ id, foto }));
        try { await salvarFotos(lista); } catch (err) { toast('As fotos não subiram: ' + err.message); }
      }
      toast(plural(total, 'registro trazido', 'registros trazidos') + '. Subindo para o servidor…');
      location.hash = 'painel'; render();
    }
  });
  const ler = txt => {
    try {
      const j = JSON.parse(txt);
      if (!j || typeof j !== 'object' || !COLS.some(c => Array.isArray(j[c]))) throw new Error();
      dados = j;
    } catch (e) { dados = null; if (String(txt).trim()) $('#bkResumo').innerHTML = '<span class="texto-ruim">Isso não parece um backup do Controle de Importação.</span>'; return; }
    resumo();
  };
  $('#bkTexto').addEventListener('input', e => ler(e.target.value));
  $('#bkArq').addEventListener('change', async e => { const f = e.target.files[0]; if (f) ler(await f.text()); });
  $('#bkSemEx').addEventListener('change', resumo);
}

function baixarBackup() {
  const d = { programa: 'BH Cabines - Controle de Importação', geradoEm: new Date().toISOString(), aj: S.aj, fotos: FOTOS };
  COLS.forEach(c => { d[c] = S[c]; });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(d)], { type: 'application/json' }));
  a.download = 'importacao-backup-' + hoje() + '.json';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/* ---------- Botões ---------- */

const A = {
  fechar: fecharModal,
  voltar: () => { UI.ped = null; render(); scrollTo(0, 0); },
  ped: (id, el) => { UI.ped = id; UI.aba = (el && el.dataset.aba) || 'itens'; UI.iq = ''; UI.in = 200; if (location.hash !== '#pedidos') location.hash = 'pedidos'; else render(); scrollTo(0, 0); },
  aba: id => { UI.aba = id; render(); },
  filtroPed: id => { UI.f = id; render(); },
  grupoPed: id => { UI.gp[id] = !UI.gp[id]; render(); },
  novoPed: fid => formPedido(null, fid),
  editPed: id => formPedido(PED(id)),
  avanca: id => { const p = PED(id); const prox = ETAPAS[etI(p.status) + 1]; if (prox && ETAPAS_MANUAIS.includes(prox[0])) mudarEtapa(id, prox[0]); else formPecasEnvio(null, id); },
  delPed: id => { const p = PED(id); confirmar('Excluir ' + p.num + '?', 'O pedido, os pagamentos e o checklist dele serão apagados. Isso não pode ser desfeito. (Produtos e cotações continuam.)', 'Excluir pedido', async () => { excluir('pedidos', id); UI.ped = null; render(); }); },
  addItem: id => escolherProdutoNoPedido(id),
  escolherItem: (id, b) => { const [pid, prid] = id.split('|'); adicionarItem(pid, prid); b.outerHTML = '<span class="chip chip-verde">adicionado</span>'; },
  novoProdNoPedido: pid => formProduto(null, pr => { adicionarItem(pid, pr.id); toast('Produto cadastrado e adicionado ao pedido'); }),
  rmItem: (id, b) => {
    const p = PED(id), idx = +b.dataset.idx, it = (p.itens || [])[idx]; if (!it) return;
    confirmar('Tirar do pedido?', `<b>${esc(pnome(it.produtoId))}</b> sai do ${esc(p.num)}. O produto continua cadastrado.`, 'Tirar do pedido', async () => {
      const atual = PED(id); salvar('pedidos', { ...atual, itens: (atual.itens || []).filter((x, i) => i !== idx) }); render();
    });
  },
  maisItens: () => { UI.in += 200; render(); },
  impPed: id => formImportarPedido(id),
  msg: id => mensagemFornecedor(id),
  planilhaPedido: id => baixarPlanilhaPedido(id),
  copiar: async id => {
    const el = $('#' + id); if (!el) return;
    try { await navigator.clipboard.writeText(el.textContent); toast('Copiado'); }
    catch (e) { const r = document.createRange(); r.selectNodeContents(el); getSelection().removeAllRanges(); getSelection().addRange(r); toast('Selecionado: copie com Ctrl+C'); }
  },
  novoPg: id => formPagamento(id),
  editPg: id => { const [pid, gid] = id.split('|'); const p = PED(pid); if (p) formPagamento(pid, (p.pagamentos || []).find(q => q.id === gid)); },
  delPg: id => {
    const [pid, gid] = id.split('|');
    confirmar('Excluir este pagamento?', 'O pagamento sai do pedido (e o comprovante vai pra lixeira do Drive).', 'Excluir', async () => {
      const p = PED(pid), x = (p.pagamentos || []).find(q => q.id === gid);
      if (x && x.comp && x.comp.drive && servidorPronto) api('importacaoExcluirArquivo', { id: x.comp.id }).catch(() => {});
      salvar('pedidos', { ...p, pagamentos: (p.pagamentos || []).filter(q => q.id !== gid) }); render();
    });
  },
  verArq: id => verArquivo(id),
  editLog: id => formLogistica(id),
  editCusto: id => formCustos(id),
  editNF: id => formNF(id),
  novaGar: pid => formGarantia(null, pid),
  editGar: id => { const g = S.garantias.find(x => x.id === id); if (g) formGarantia(g); },
  delGar: id => confirmar('Excluir esta garantia?', 'O registro da peça com problema será apagado.', 'Excluir', async () => { excluir('garantias', id); render(); }),
  novoForn: () => formFornecedor(null),
  editForn: id => formFornecedor(F(id)),
  delForn: id => {
    if (S.pedidos.some(p => p.fornecedorId === id)) { toast('Este fornecedor tem pedidos: não dá para excluir'); return; }
    confirmar('Excluir ' + fcurto(id) + '?', 'O fornecedor e as cotações dele serão apagados.', 'Excluir', async () => {
      S.cotacoes.filter(c => c.fornecedorId === id).forEach(c => excluir('cotacoes', c.id));
      if (S.rfq.some(r => r.id === id)) excluir('rfq', id);
      excluir('fornecedores', id); render();
    });
  },
  anexarForn: id => anexarNoFornecedor(id),
  delArqForn: id => {
    const [fid, aid] = id.split('|');
    confirmar('Remover este arquivo?', 'O arquivo sai do fornecedor e vai pra lixeira do Google Drive.', 'Remover', async () => {
      const f = F(fid);
      salvar('fornecedores', { ...f, catalogos: (f.catalogos || []).filter(c => c.id !== aid) });
      if (servidorPronto) api('importacaoExcluirArquivo', { id: aid }).catch(() => {});
      render();
    });
  },
  importar: fid => formImportarPrecos(fid),
  rfqAbrir: id => rfqJanela(id),
  rfqDel: id => { const [fid, i] = id.split('|'); const r = rfqDoc(fid); r.itens.splice(+i, 1); salvar('rfq', r); rfqJanela(fid); render(); },
  rfqLimpa: fid => confirmar('Limpar a lista de cotação?', 'As peças saem da lista. Produtos e cotações continuam iguais.', 'Limpar', async () => { salvar('rfq', { ...rfqDoc(fid), itens: [] }); render(); }),
  rfqMsg: fid => rfqMensagem(fid),
  rfqPreco: fid => rfqLancarPrecos(fid),
  filtroFalta: k => { UI.ff = k; render(); },
  abaMarca: k => { UI.fm = k || ''; if (k) UI.fn.marca = k; lsSet(LS_MARCA, UI.fm); render(); },
  ftFotoNova: () => janelaFoto('', 'Foto da peça nova'),
  ftProcurar: () => { const z = $('#zonaColar'); if (!z) return; const alvo = z.dataset.alvo; pedirImagem().then(f => { if (f) usarFoto(alvo, f); }); },
  ftFoto: id => zoomFalta(id),
  ftFotoTrocar: id => { const x = S.rfq.find(r => r.id === id); janelaFoto(id, 'Trocar foto · ' + ((x && (x.desc || x.cod)) || 'peça')); },
  ftFotoTirar: id => confirmar('Tirar a foto?', 'A foto desta peça será apagada.', 'Tirar foto', async () => {
    exigirServidor();
    const x = S.rfq.find(r => r.id === id), lista = [{ id, foto: '' }];
    if (x && String(x.cod || '').trim() && FOTOS[pecaId(x.cod)]) lista.push({ id: pecaId(x.cod), foto: '' });
    await salvarFotos(lista); render();
  }),
  ftDel: id => {
    const x = S.rfq.find(r => r.id === id); if (!x) return;
    const pc = pecaDe(x.cod), outras = pc && FALTAS().some(o => o.id !== id && mesmoCodigo(o.cod, x.cod));
    if (!pc || outras) { confirmar('Apagar da lista?', `<b>${esc(x.desc || x.cod)}</b> sai da pré-cotação.`, 'Apagar', async () => { excluirFalta(id); render(); }); return; }
    modal({
      titulo: 'Apagar da lista?',
      html: `<p class="inteiro" style="font-size:.88rem;line-height:1.5"><b>${esc(x.desc || x.cod)}</b> sai da pré-cotação.</p>
        <p class="inteiro dica" style="line-height:1.5">As informações do código <b>${esc(x.cod)}</b> continuam salvas: da próxima vez que digitar esse código, a marca, a descrição, o código original e a foto já vêm preenchidos.</p>
        <label class="check inteiro"><input type="checkbox" name="apagarPeca"> Apagar também as informações salvas desse código (foi um cadastro errado)</label>`,
      botao: 'Apagar da lista', semFoco: true,
      salvar: async fd => { excluirFalta(id); if (fd.apagarPeca) { apagarPeca(x.cod); toast('Apagada da lista e das informações salvas'); } render(); }
    });
  },
  ftLimpaOk: () => { const ok = FALTAS().filter(x => situ(x) === 'ok'); confirmar('Limpar os resolvidos?', `${plural(ok.length, 'peça resolvida sai', 'peças resolvidas saem')} da lista. As outras ficam.`, 'Limpar', async () => { ok.forEach(x => excluirFalta(x.id)); if (UI.ff === 'ok') UI.ff = 'abertos'; render(); }); },
  ftPlanilha: () => formPlanilhaCotacao(),
  ftDoProduto: id => faltaDoProduto(id),
  novoProd: () => formProduto(null),
  editProd: id => formProduto(P(id)),
  delProd: id => {
    if (S.pedidos.some(p => (p.itens || []).some(i => i.produtoId === id))) { toast('Produto usado em pedidos: não dá para excluir'); return; }
    confirmar('Excluir ' + pnome(id) + '?', 'O produto, a foto e as cotações dele serão apagados.', 'Excluir', async () => {
      S.cotacoes.filter(c => c.produtoId === id).forEach(c => excluir('cotacoes', c.id));
      excluir('produtos', id);
      if (FOTOS[id] && servidorPronto) salvarFotos([{ id, foto: '' }]).catch(() => {});
      render();
    });
  },
  fotoProd: id => escolherFoto(id),
  tirarFoto: id => confirmar('Tirar a foto?', 'A foto deste produto será apagada.', 'Tirar foto', async () => { exigirServidor(); await salvarFotos([{ id, foto: '' }]); render(); }),
  zoomP: id => {
    const p = P(id); if (!p || !FOTOS[id]) return;
    modal({
      titulo: pnome(id),
      html: `<div class="inteiro"><img class="foto-grande" src="${FOTOS[id]}" alt="Foto de ${esc(p.nome)}"><p class="dica" style="margin-top:8px">${p.oem ? 'OEM ' + esc(p.oem) : ''}</p></div>`,
      extra: `<button type="button" class="btn blinha" data-a="fotoProd" data-id="${esc(id)}">Trocar foto</button><button type="button" class="btn bperigo" data-a="tirarFoto" data-id="${esc(id)}">Tirar foto</button>`
    });
  },
  novaCot: id => formCotacao(null, id),
  editCot: id => formCotacao(S.cotacoes.find(c => c.id === id)),
  delCot: id => confirmar('Excluir esta cotação?', 'A cotação será apagada.', 'Excluir', async () => { excluir('cotacoes', id); render(); }),
  maisProdutos: () => { UI.pn += 60; render(); },
  importarBackup: () => formTrazerBackup(),
  baixarBackup: () => baixarBackup(),
  recarregar: () => location.reload(),
  limpaEx: () => confirmar('Limpar exemplos?', 'Apaga só os registros de exemplo. O que vocês cadastraram fica.', 'Limpar exemplos', async () => {
    COLS.forEach(c => S[c].filter(x => x.ex).forEach(x => excluir(c, x.id)));
    toast('Exemplos removidos'); render();
  })
};

/* ---------- Eventos ---------- */

// Mudança num campo da tela que redesenha: espera o clique terminar (senão o botão
// clicado some no meio do clique e o clique se perde).
let ponteiroAbaixo = false, renderDepoisDoClique = false;
document.addEventListener('pointerdown', () => { ponteiroAbaixo = true; }, true);
document.addEventListener('pointerup', () => { ponteiroAbaixo = false; if (renderDepoisDoClique) { renderDepoisDoClique = false; setTimeout(render, 0); } }, true);
function renderSeguro() { if (ponteiroAbaixo) renderDepoisDoClique = true; else render(); }

document.addEventListener('click', e => {
  const b = e.target.closest('[data-a]');
  if (!b) return;
  const f = A[b.dataset.a];
  if (!f) return;
  e.preventDefault();
  f(b.dataset.id, b, e);
});

document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.doc) {
    const p = PED(t.dataset.id); if (!p) return;
    salvar('pedidos', { ...p, docs: { ...(p.docs || {}), [t.dataset.doc]: t.checked } });
    renderSeguro(); return;
  }
  if (t.dataset.it) {
    const p = PED(t.dataset.pid); if (!p) return;
    const itens = JSON.parse(JSON.stringify(p.itens || []));
    const it = itens[+t.dataset.idx]; if (!it) return;
    it[t.dataset.it] = N(t.value);
    salvar('pedidos', { ...p, itens });
    renderSeguro(); return;
  }
  if (t.dataset.rq) {
    const [fid, i] = t.dataset.rq.split('|');
    const r = rfqDoc(fid); if (!r.itens[+i]) return;
    r.itens[+i].q = String(t.value).trim() === '' ? '' : N(t.value);
    salvar('rfq', r); return;
  }
  if (t.dataset.ft) {
    const x = S.rfq.find(r => r.id === t.dataset.id); if (!x) return;
    const k = t.dataset.ft;
    const v = k === 'q' ? (String(t.value).trim() === '' ? '' : N(t.value)) : String(t.value).trim();
    if (k === 'desc' && !v) { t.value = x.desc || ''; toast('A descrição não pode ficar vazia'); return; }
    if (k === 'cod' && v && FALTAS().some(o => o.id !== x.id && situ(o) !== 'ok' && mesmoCodigo(o.cod, v))) toast('Atenção: o código ' + v + ' aparece em outra linha da lista');
    const novo = salvar('rfq', { ...x, [k]: v });
    if (['cod', 'marca', 'desc', 'oem', 'obs'].includes(k)) {
      guardarPeca(novo);
      // código corrigido: a foto acompanha
      if (k === 'cod' && v && String(x.cod || '').trim() && FOTOS[pecaId(x.cod)] && !FOTOS[pecaId(v)] && servidorPronto) salvarFotos([{ id: pecaId(v), foto: FOTOS[pecaId(x.cod)] }]).then(renderSeguro).catch(() => {});
    }
    if (k === 'situ' || k === 'marca' || k === 'cod') renderSeguro(); else if (k === 'q') t.value = v === '' ? '' : fQ(v);
    return;
  }
  if (t.id === 'ftCod') { completarPeloCodigo(t.value.trim()); return; }
  if (t.id === 'selEtapa') { mudarEtapa(t.dataset.id, t.value); return; }
  if (t.id === 'filtroForn') { UI.pf = t.value; UI.pn = 60; render(); }
});

let timerBusca = null;
document.addEventListener('input', e => {
  if (e.target.form && e.target.form.id === 'formFalta' && e.target.name) { UI.fn[e.target.name] = e.target.value; if (e.target.id === 'ftCod') completarPeloCodigo(e.target.value.trim()); return; }
  const campo = { buscaPedidos: 'q', buscaItens: 'iq', buscaProdutos: 'pq', buscaFaltas: 'fq' }[e.target.id];
  if (!campo) return;
  UI[campo] = e.target.value;
  if (campo === 'pq') UI.pn = 60;
  if (campo === 'iq') UI.in = 200;
  clearTimeout(timerBusca);
  timerBusca = setTimeout(render, 160);
});

document.addEventListener('submit', async e => {
  if (e.target.id === 'formFalta') { e.preventDefault(); anotarFalta(); return; }
  if (e.target.id !== 'formAjustes') return;
  e.preventDefault();
  const fd = Object.fromEntries(new FormData(e.target));
  const a = {};
  Object.keys(fd).forEach(k => { a[k] = k === 'creditos' ? fd[k] : N(fd[k]); });
  const b = e.target.querySelector('button[type=submit]');
  b.disabled = true;
  try { exigirServidor(); await salvarAjustes(a); toast('Ajustes salvos'); b.blur(); render(); }
  catch (err) { toast('Não foi possível salvar: ' + err.message); }
  finally { b.disabled = false; }
});

document.addEventListener('paste', e => {
  const zona = $('#modal').classList.contains('aberto') ? $('#zonaColar') : null;
  if (!zona && (UI.v !== 'precotacao' || !carregado || $('#modal').classList.contains('aberto'))) return;
  const cd = e.clipboardData; if (!cd) return;
  if (zona) {   // janela de foto aberta: a imagem vai pra peça dela
    e.preventDefault();
    const it = [...cd.items].find(i => i.kind === 'file' && /^image\//.test(i.type)), b = it && it.getAsFile();
    if (b) usarFoto(zona.dataset.alvo, b); else toast('Não tem imagem copiada. Copie a foto (botão direito → Copiar imagem) e cole de novo.');
    return;
  }
  if ((cd.getData('text/plain') || '').trim()) return;   // texto (até células copiadas do Excel): cola normal
  const item = [...cd.items].find(i => i.kind === 'file' && /^image\//.test(i.type));
  const blob = item && item.getAsFile(); if (!blob) return;
  e.preventDefault();
  const tr = document.activeElement && document.activeElement.closest && document.activeElement.closest('tr[data-falta]');
  if (tr) fotoNaFalta(tr.dataset.falta, blob); else fotoDaPecaNova(blob);
});

document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#modal').classList.contains('aberto')) fecharModal(); });
$('#modal').addEventListener('mousedown', e => { if (e.target.id === 'modal') fecharModal(); });

/* ---------- Início ---------- */

Object.assign(A, A_COT);   // ações da tela de Cotações (js/cotacoes.js)
Object.assign(A, A_COMPRA);   // pedido de compra (js/compra.js)
Object.assign(A, A_ENV);   // envios / containers (js/envios.js)

(async function iniciar() {
  $('#headerDate').textContent = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
  addEventListener('hashchange', route);
  if (!sessaoAtual()) {
    mostrarSemAcesso('Entre no sistema pelo menu principal para usar o Controle de Importação.');
    route();
    return;
  }
  usarCopia();
  route();
  // Confere se o servidor já tem o Controle de Importação. Se não responder, tenta de novo
  // sozinho (30 s, 1 min, 2 min… até 5 min) — o que for gravado fica no aparelho e sobe depois.
  for (let espera = 30000; ; espera = Math.min(espera * 2, 300000)) {
    try {
      const st = await fetch(SYNC_URL + '?action=importacaoStatus&t=' + Date.now()).then(r => r.json());
      if (!st || st.ok !== true) throw new Error('servidor sem a Importação');
      break;
    } catch (e) {
      sync('⚠ Sem o servidor', 'ruim');
      avisoTopo('O servidor ainda não respondeu pelo Controle de Importação' + (carregado ? '. Mostrando a última cópia guardada neste aparelho; o que for gravado fica guardado aqui e sobe sozinho quando o servidor responder.' : '. Vou tentar de novo sozinho em instantes.'), true);
      if (!carregado && !falhaInicial) { falhaInicial = 'Confira a internet. Vou tentar de novo sozinho; se continuar assim, avise a administração (o servidor pode ainda não ter a parte do Controle de Importação instalada).'; render(); }
      await new Promise(ok => setTimeout(ok, espera));
    }
  }
  avisoTopo('');
  servidorPronto = true;
  try { await carregarTudo(); }
  catch (e) { if (!semAcesso) { sync('⚠ Sem conexão', 'ruim'); toast('Não consegui carregar do servidor: ' + e.message); if (!carregado) falhaInicial = 'O servidor respondeu, mas os dados não chegaram (' + e.message + '). Tente de novo em instantes.'; render(); } }
  if (semAcesso) return;
  enviarPendentes();
  carregarFotos();
  setInterval(conferirMudancas, 45000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { conferirMudancas(); enviarPendentes(); } });
  addEventListener('online', enviarPendentes);
})();
