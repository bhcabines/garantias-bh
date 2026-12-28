/* ============================================================================
   COCKPIT COMERCIAL — dashboard-geral.js
   Painel 2: filtros, cards, gráficos e Corrida Comercial. Toda a filtragem é
   client-side sobre os dados já carregados em Cockpit.State.
   ============================================================================ */
window.Cockpit = window.Cockpit || {};

Cockpit.DashboardGeral = (function () {
  const MESES = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];

  const TRUCK_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<rect x="1" y="3" width="15" height="13"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/>' +
    '<circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg>';

  function fmt(v) { return Cockpit.Charts.fmtMoeda(v); }
  function fmtPerc(v) { return (Number(v) || 0).toFixed(1).replace('.', ',') + '%'; }
  function chaveMesAno(mes, ano) { return ano + '-' + String(mes).padStart(2, '0'); }

  // Vendedor logado (null = gestor). Vendedor só filtra os próprios números e, na
  // Corrida e no gráfico de participação, só enxerga o próprio nome.
  function meuVendedor() {
    return Cockpit.DashboardIndividual ? Cockpit.DashboardIndividual.vendedorAtual() : null;
  }
  function ehMeuCodigo(eu, codigo) {
    return !!eu && Cockpit.Calc.normalizarCodigoVendedor(codigo) === Cockpit.Calc.normalizarCodigoVendedor(eu.codigo);
  }

  /* ---------------------------------------------------------------------
     FILTROS
     --------------------------------------------------------------------- */
  // Mês comercial de hoje (do dia 28 em diante já é o mês seguinte): { mes, ano }.
  function mesComercialHoje() {
    const h = new Date();
    const iso = h.getFullYear() + '-' + String(h.getMonth() + 1).padStart(2, '0') + '-' + String(h.getDate()).padStart(2, '0');
    const p = Cockpit.Calc.mesComercialDaData(iso).split('-');
    return { mes: String(Number(p[1])), ano: p[0] };
  }

  function populateFiltros() {
    const selMes = document.getElementById('filtroMes');
    const selAno = document.getElementById('filtroAno');
    const selVend = document.getElementById('filtroVendedor');
    const hoje = new Date();
    const atual = mesComercialHoje();

    const mesAtual = selMes.value || atual.mes;
    selMes.innerHTML = MESES.map(function (m, i) { return '<option value="' + (i + 1) + '">' + m + '</option>'; }).join('');
    selMes.value = mesAtual;

    const vendas = Cockpit.State.getVendas();
    // Anos: o de agora, o do mês comercial, o próximo (pra ver metas planejadas),
    // os que têm vendas e os que têm metas salvas.
    const anos = {};
    anos[hoje.getFullYear()] = true;
    anos[atual.ano] = true;
    anos[hoje.getFullYear() + 1] = true;
    vendas.forEach(function (r) { if (r.data) anos[Cockpit.Calc.mesComercialDaData(r.data).slice(0, 4)] = true; });
    Object.keys(Cockpit.State.getConfig()).forEach(function (k) { if (/^\d{4}-/.test(k)) anos[k.slice(0, 4)] = true; });
    const anoAtual = selAno.value || atual.ano;
    selAno.innerHTML = Object.keys(anos).sort().reverse().map(function (a) { return '<option value="' + a + '">' + a + '</option>'; }).join('');
    selAno.value = anoAtual;

    const vendedorAtual = selVend.value;
    // Vendedor só escolhe entre a equipe toda e ele mesmo.
    const eu = meuVendedor();
    const roster = (eu ? [eu] : Cockpit.State.getVendedores().slice()).sort(function (a, b) { return a.nome.localeCompare(b.nome); });
    selVend.innerHTML = '<option value="">Todos</option>' + roster.map(function (v) {
      return '<option value="' + v.codigo + '">' + v.nome + '</option>';
    }).join('');
    selVend.value = roster.some(function (v) { return v.codigo === vendedorAtual; }) ? vendedorAtual : '';

    const selSetor = document.getElementById('filtroSetor');
    const setorAtual = selSetor.value;
    selSetor.innerHTML = '<option value="">Todos</option>' + Cockpit.State.SETORES.map(function (s) {
      return '<option value="' + s + '">' + Cockpit.State.setorLabel(s) + '</option>';
    }).join('');
    selSetor.value = setorAtual;
  }

  function wireFiltros() {
    ['filtroMes', 'filtroAno', 'filtroVendedor', 'filtroSetor'].forEach(function (id) {
      document.getElementById(id).addEventListener('change', render);
    });
    document.getElementById('btnLimparFiltros').addEventListener('click', function () {
      const atual = mesComercialHoje();
      document.getElementById('filtroMes').value = atual.mes;
      document.getElementById('filtroAno').value = atual.ano;
      document.getElementById('filtroVendedor').value = '';
      document.getElementById('filtroSetor').value = '';
      render();
    });
  }

  function getFiltros() {
    const eu = meuVendedor();
    let vendedorCodigo = document.getElementById('filtroVendedor').value;
    if (eu && vendedorCodigo && !ehMeuCodigo(eu, vendedorCodigo)) vendedorCodigo = '';
    return {
      mes: document.getElementById('filtroMes').value,
      ano: document.getElementById('filtroAno').value,
      vendedorCodigo: vendedorCodigo,
      setor: document.getElementById('filtroSetor').value
    };
  }

  // ignoreSetor: usado pelos cards/gráfico que precisam ver os dois setores
  // juntos mesmo quando o filtro de Setor está aplicado (ex.: comparativo Telemarketing x Balcão).
  function getVendasFiltradas(ignoreSetor) {
    const f = getFiltros();
    const prefixo = chaveMesAno(f.mes, f.ano);
    return Cockpit.State.getVendas().filter(function (r) {
      // Mês comercial: do dia 28 do mês anterior ao dia 27 do mês vigente — não é o
      // mês calendário puro (ver Cockpit.Calc.mesComercialDaData).
      if (Cockpit.Calc.mesComercialDaData(r.data) !== prefixo) return false;
      // normalizarCodigoVendedor evita perder linhas cujo código voltou do Google
      // Sheets como número puro (zeros à esquerda derrubados) — ver calc.js.
      if (f.vendedorCodigo && Cockpit.Calc.normalizarCodigoVendedor(r.vendedorCodigo) !== Cockpit.Calc.normalizarCodigoVendedor(f.vendedorCodigo)) return false;
      if (!ignoreSetor && f.setor && r.setor !== f.setor) return false;
      return true;
    });
  }

  /* ---------------------------------------------------------------------
     RENDER
     --------------------------------------------------------------------- */
  function render() {
    const f = getFiltros();
    const cfg = Cockpit.State.getConfig();
    const metaCfg = cfg[chaveMesAno(f.mes, f.ano)] || { metaGeral: 0, metasPorSetor: {}, diasTrabalhados: 0 };
    const metasPorSetor = metaCfg.metasPorSetor || {};
    const roster = Cockpit.State.getVendedores();
    // Meta de cada setor já somada com o que os vendedores de férias vão gerar de meta
    // própria nos dias em que efetivamente trabalharem (ver calc.js/metasSetorAjustadas).
    const metasAjustadas = Cockpit.Calc.metasSetorAjustadas(metasPorSetor, roster, metaCfg.diasFeriasPorVendedor, metaCfg.metaTotalFeriasPorVendedor);
    // Meta Geral já é digitada como o total FINAL do mês (incluindo o que os
    // vendedores com meta diferenciada vão gerar) — validado na tela de Metas do Mês
    // pra bater com a soma ajustada dos setores. Não soma o extra de novo aqui.
    const metaGeralAjustada = Number(metaCfg.metaGeral) || 0;

    const linhas = getVendasFiltradas(false);
    const linhasAmbosSetores = getVendasFiltradas(true);

    // Quando o filtro é por um vendedor específico, a meta usada (card de %, valor
    // restante, meta diária e linha tracejada do gráfico) passa a ser a META
    // INDIVIDUAL dele — nunca a do setor/geral. O ranking aqui roda sobre o
    // CADASTRO INTEIRO (só exclui inativos), nunca só o vendedor filtrado — senão a
    // divisão "meta do setor ÷ ativos do setor" trataria ele como único ativo do
    // setor e devolveria a meta do setor inteiro como se fosse a dele.
    let metaUsada, metaDiaria, labelMetaGrafico;
    if (f.vendedorCodigo) {
      const rosterCompleto = roster.filter(function (v) { return v.status !== 'inativo'; });
      const rankingCompleto = Cockpit.Calc.rankingVendedores(linhasAmbosSetores, rosterCompleto, metasPorSetor, metaCfg.vendedoresPresentes, metaCfg.diasTrabalhados, metaCfg.diasFeriasPorVendedor, metaCfg.metaTotalFeriasPorVendedor);
      const meuRanking = rankingCompleto.find(function (r) {
        return Cockpit.Calc.normalizarCodigoVendedor(r.codigo) === Cockpit.Calc.normalizarCodigoVendedor(f.vendedorCodigo);
      });
      metaUsada = meuRanking && meuRanking.metaIndividual != null ? meuRanking.metaIndividual : 0;
      metaDiaria = meuRanking && meuRanking.metaIndividualDiaria != null ? meuRanking.metaIndividualDiaria : 0;
      labelMetaGrafico = 'Meta Diária Individual';
    } else {
      metaUsada = f.setor ? (metasAjustadas[f.setor] || 0) : metaGeralAjustada;
      metaDiaria = Cockpit.Calc.metaDiaria(metaUsada, metaCfg.diasTrabalhados);
      labelMetaGrafico = 'Meta Diária Geral';
    }

    const vendasAcumuladas = linhas.reduce(function (s, r) { return s + (Number(r.vendas) || 0); }, 0);
    const diasComDados = Cockpit.Calc.diasImportadosNoMes(linhas);
    const percAtingido = Cockpit.Calc.percAtingido(vendasAcumuladas, metaUsada);
    const valorRestante = Cockpit.Calc.valorRestante(vendasAcumuladas, metaUsada);
    const mediaDiaria = Cockpit.Calc.mediaDiariaRealizada(vendasAcumuladas, diasComDados);
    // % Meta Ideal: quanto do mês já deveria ter sido cumprido até agora, considerando
    // só os dias já com dado importado (ex.: 1 de 25 dias trabalhados = 4% ideal) —
    // comparar com percAtingido mostra se está adiantado ou atrasado no ritmo.
    const diasTrabalhados = Number(metaCfg.diasTrabalhados) || 0;
    const percIdeal = diasTrabalhados > 0 ? (diasComDados / diasTrabalhados * 100) : null;

    document.getElementById('cardVendasAcum').textContent = fmt(vendasAcumuladas);
    document.getElementById('cardMetaGeral').textContent = fmt(metaUsada);
    document.getElementById('cardPercAtingido').textContent = fmtPerc(percAtingido);
    document.getElementById('cardPercIdeal').textContent = percIdeal != null ? fmtPerc(percIdeal) : '—';
    document.getElementById('cardValorRestante').textContent = fmt(valorRestante);
    document.getElementById('cardMetaDiaria').textContent = fmt(metaDiaria);
    document.getElementById('cardMediaDiaria').textContent = fmt(mediaDiaria);

    const porSetor = Cockpit.Calc.agregarPorSetor(linhasAmbosSetores);
    document.getElementById('cardsSetorGrid').innerHTML = Cockpit.State.SETORES.map(function (s) {
      const total = porSetor[s] ? porSetor[s].total : 0;
      const meta = metasAjustadas[s] || 0;
      return '<div class="sum-card sum-card-setor">' +
        '<span class="sum-label">' + Cockpit.State.setorLabel(s) + '</span>' +
        '<div class="setor-mini-stats">' +
          '<div><small>Acumulado</small><strong>' + fmt(total) + '</strong></div>' +
          '<div><small>Meta</small><strong>' + fmt(meta) + '</strong></div>' +
          '<div><small>%</small><strong>' + fmtPerc(Cockpit.Calc.percAtingido(total, meta)) + '</strong></div>' +
        '</div></div>';
    }).join('');

    const ranking = Cockpit.Calc.rankingVendedores(linhas, roster, metasPorSetor, metaCfg.vendedoresPresentes, metaCfg.diasTrabalhados, metaCfg.diasFeriasPorVendedor, metaCfg.metaTotalFeriasPorVendedor);
    Cockpit.Charts.renderParticipacao('chartParticipacao', ranking, meuVendedor());

    const dias = Cockpit.Calc.agregarPorDia(linhas);
    Cockpit.Charts.renderDiarioSetor('chartDiarioSetor', dias, metaDiaria, labelMetaGrafico);

    renderCorrida(f);
  }

  function renderCorrida(filtros) {
    const cfg = Cockpit.State.getConfig();
    const metaCfg = cfg[chaveMesAno(filtros.mes, filtros.ano)] || { metasPorSetor: {} };

    // O ranking roda sobre o CADASTRO INTEIRO (só exclui inativos) — filtrar o
    // roster por setor/vendedor ANTES de calcular quebraria a divisão "meta do
    // setor ÷ ativos do setor" pra quem sobrasse. O filtro de setor/vendedor só
    // decide o que APARECE na lista, depois que a meta de cada um já foi calculada
    // corretamente contra o time inteiro.
    const rosterCompleto = Cockpit.State.getVendedores().filter(function (v) { return v.status !== 'inativo'; });
    const linhas = getVendasFiltradas(false);
    const rankingCompleto = Cockpit.Calc.rankingVendedores(linhas, rosterCompleto, metaCfg.metasPorSetor || {}, metaCfg.vendedoresPresentes, metaCfg.diasTrabalhados, metaCfg.diasFeriasPorVendedor, metaCfg.metaTotalFeriasPorVendedor);
    const ranking = rankingCompleto.filter(function (r) {
      if (filtros.setor && r.setor !== filtros.setor) return false;
      if (filtros.vendedorCodigo && Cockpit.Calc.normalizarCodigoVendedor(r.codigo) !== Cockpit.Calc.normalizarCodigoVendedor(filtros.vendedorCodigo)) return false;
      return true;
    });

    const eu = meuVendedor();
    document.getElementById('corridaSub').textContent = 'Cada caminhão mostra o quanto o vendedor já percorreu em direção à própria meta individual.'
      + (eu ? ' O seu aparece em destaque; o nome dos colegas fica oculto.' : '');

    const container = document.getElementById('corridaContainer');
    if (!ranking.length) {
      container.innerHTML = '<p class="corrida-empty">Nenhum vendedor ativo para os filtros selecionados.</p>';
      return;
    }

    const comMeta = ranking.filter(function (v) { return v.percAtingidoIndividual !== null; })
      .sort(function (a, b) { return b.percAtingidoIndividual - a.percAtingidoIndividual; });
    const semMeta = ranking.filter(function (v) { return v.percAtingidoIndividual === null; });

    let html = comMeta.map(function (v, i) { return linhaCorrida(v, false, i + 1, eu); }).join('');
    if (semMeta.length) {
      html += '<div class="muted" style="margin-top:6px;text-transform:uppercase;font-size:.65rem;font-weight:700;letter-spacing:.4px">Meta pendente</div>';
      html += semMeta.map(function (v) { return linhaCorrida(v, true, null, eu); }).join('');
    }
    container.innerHTML = html;
  }

  // posicao: 1, 2, 3... (null em "Meta pendente"). eu: vendedor logado — aí só a
  // linha dele mostra nome e posição; a dos colegas fica borrada, e o nome de
  // verdade nem vai pra página (embaixo do borrão vai um texto qualquer).
  function linhaCorrida(v, pendente, posicao, eu) {
    const perc = pendente ? 0 : Math.min(v.percAtingidoIndividual, 100);
    const completo = !pendente && v.percAtingidoIndividual >= 100;
    const percLabel = pendente ? 'Meta pendente' : fmtPerc(v.percAtingidoIndividual);
    const valoresLabel = pendente ? fmt(v.acumulado) + ' vendido' : fmt(v.acumulado) + ' de ' + fmt(v.metaIndividual);
    const metaFimPista = pendente ? '' : '<span class="corrida-meta-label">' + fmt(v.metaIndividual) + '</span>';
    const souEu = ehMeuCodigo(eu, v.codigo);
    const oculto = !!eu && !souEu;
    const quem = oculto ? 'Colega' : (souEu ? 'Você' : v.nome);

    return '<div class="corrida-row' + (pendente ? ' pendente' : '') + (souEu ? ' eu' : '') + '">' +
      '<div class="corrida-label">' +
        (posicao ? '<span class="corrida-pos' + (oculto ? ' corrida-oculto' : '') + '">' + (oculto ? '0' : posicao) + 'º</span>' : '') +
        (oculto
          ? '<span class="corrida-nome corrida-oculto" aria-label="Nome oculto">Vendedor da equipe</span>'
          : '<span class="corrida-nome">' + v.nome + '</span>' + (souEu ? '<span class="corrida-voce">Você</span>' : '')) +
        Cockpit.State.setorBadgeHtml(v.setor) +
        '<span class="corrida-valores">' + valoresLabel + '</span>' +
        '<span class="corrida-perc">' + percLabel + '</span>' +
      '</div>' +
      '<div class="corrida-track">' +
        '<div class="corrida-linha-chegada"></div>' +
        metaFimPista +
        '<button type="button" class="corrida-truck' + (completo ? ' completo' : '') + '" style="left:' + perc + '%" ' + (pendente ? 'disabled' : '') +
          ' title="' + quem + (pendente ? ' — meta individual ainda não cadastrada' : ' — ' + percLabel + ' da meta') + '">' + TRUCK_SVG + (completo ? '🏁' : '') + '</button>' +
      '</div>' +
    '</div>';
  }

  function init() {
    populateFiltros();
    wireFiltros();
    render();
  }

  return {
    init: init,
    render: render,
    populateFiltros: populateFiltros
  };
})();
